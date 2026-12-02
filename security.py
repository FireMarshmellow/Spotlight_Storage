"""Security helpers for Spotlight Storage.

Threat model: the app is usually self-hosted on a home LAN, sometimes exposed on
port 5000 or published through a reverse proxy. Everything here is designed so a
default LAN install keeps working without configuration, while the dangerous
cases (cross-site requests and DNS rebinding from a malicious web page, SSRF,
script injection, oversized uploads) are blocked.

Optional environment variables:
  SPOTLIGHT_API_TOKEN      If set, every API call must send it as
                           "Authorization: Bearer <token>" or "X-API-Key: <token>".
  SPOTLIGHT_ALLOWED_HOSTS  Extra host names the app may be reached at, e.g. the
                           domain of a reverse proxy: "spotlight.example.com".
                           IP addresses, localhost, single-label names and local
                           names (*.local, *.lan, *.home.arpa, ...) always work.
  SPOTLIGHT_AUTH           Optional login for the whole app:
                             basic  - username/password (SPOTLIGHT_AUTH_USER,
                                      SPOTLIGHT_AUTH_PASSWORD)
                             proxy  - trust a login proxy (authentik, Pangolin,
                                      oauth2-proxy for Google, ...) that sends the
                                      signed-in user in SPOTLIGHT_AUTH_HEADER
                                      (default Remote-User), only from
                                      SPOTLIGHT_TRUSTED_PROXIES (IPs/networks).
                                      SPOTLIGHT_AUTH_ALLOWED_USERS optionally
                                      limits which users may sign in.
                           The API token keeps working in every mode (Home Assistant).
  SPOTLIGHT_ALLOW_PUBLIC_WLED  Set to 1 to allow WLED nodes on public addresses.
"""
import base64
import hmac
import ipaddress
import os
import re
import socket
import threading
import time
from collections import defaultdict, deque
from urllib.parse import urljoin, urlsplit

import requests
from requests.adapters import HTTPAdapter

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

MAX_UPLOAD_BYTES = 10 * 1024 * 1024          # images and backup files
MAX_PROXY_IMAGE_BYTES = 10 * 1024 * 1024
PROXY_TIMEOUT = (3.05, 10)                    # (connect, read) seconds
PROXY_MAX_REDIRECTS = 3

# Paths that require the API token (when configured and no login is set up).
# Images and static assets stay public because <img> tags cannot send headers.
PROTECTED_PREFIXES = ('/api/', '/led/', '/upload', '/test_lights', '/proxy-image')

# Always reachable without login: the container health check
PUBLIC_PATHS = ('/healthz',)

# GET endpoints that change state (light LEDs etc.). They get the same
# cross-site protection as POST/PUT/DELETE.
STATE_CHANGING_GET_PREFIXES = ('/api/find', '/api/findItem', '/proxy-image', '/api/export')

# Host names that can only be local, so a DNS-rebinding page cannot use them
LOCAL_HOST_SUFFIXES = ('.local', '.lan', '.home', '.home.arpa', '.internal', '.localdomain', '.localhost', '.intranet')

# Failed logins / tokens: at most this many per client address per window
AUTH_FAILURE_LIMIT = 10
AUTH_FAILURE_WINDOW = 300  # seconds

CONTENT_SECURITY_POLICY = "; ".join([
    "default-src 'self'",
    # All libraries are served from /static/vendor, so no third-party script hosts
    "script-src 'self'",
    # Bootstrap/Tagify/Cropper set inline styles
    "style-src 'self' 'unsafe-inline'",
    # Item images may be hosted anywhere; cropper uses blob: URLs
    "img-src 'self' data: blob: http: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])

SECURITY_HEADERS = {
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()',
}


def api_token():
    return os.getenv('SPOTLIGHT_API_TOKEN', '').strip()


def allowed_hosts():
    raw = os.getenv('SPOTLIGHT_ALLOWED_HOSTS', '')
    return {_host_without_port(h) for h in raw.split(',') if h.strip()}


def auth_mode():
    return os.getenv('SPOTLIGHT_AUTH', '').strip().lower()


def _env_list(name):
    return [v.strip() for v in os.getenv(name, '').split(',') if v.strip()]


# ---------------------------------------------------------------------------
# Host check (DNS rebinding)
# ---------------------------------------------------------------------------

def _host_without_port(host):
    host = (host or '').strip().lower()
    if host.startswith('['):                      # [ipv6]:port
        return host[1:host.find(']')] if ']' in host else host
    return host.rsplit(':', 1)[0] if host.count(':') == 1 else host


def is_local_hostname(host):
    """True for names a website on the internet cannot make a browser use:
    IP addresses, localhost, single-label names (container/NetBIOS names) and
    local-only suffixes."""
    host = _host_without_port(host).rstrip('.')
    if not host:
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        pass
    if host == 'localhost' or '.' not in host:
        return True
    return host.endswith(LOCAL_HOST_SUFFIXES)


def check_host(request):
    """Reject Host headers a DNS-rebinding attack would use (public domain
    names that are not explicitly allowed)."""
    host = _host_without_port(request.host)
    if host in allowed_hosts() or is_local_hostname(host):
        return None
    return (f"Host '{host}' not allowed. If you use this name on purpose (e.g. a reverse proxy), "
            "add it to SPOTLIGHT_ALLOWED_HOSTS.")


# ---------------------------------------------------------------------------
# Cross-site requests (CSRF)
# ---------------------------------------------------------------------------

def is_cross_site(request):
    """True when a browser sent this request on behalf of another website.
    'same-site' (e.g. another app on the same host but a different port) counts
    as foreign too."""
    if request.headers.get('Sec-Fetch-Site', '').lower() in ('cross-site', 'same-site'):
        return True
    origin = request.headers.get('Origin')
    if origin is None:
        return False                              # non-browser clients (Home Assistant, curl)
    if origin == 'null':
        return True                               # sandboxed iframes, file:// pages
    parts = urlsplit(origin)
    return parts.netloc.lower() != (request.host or '').lower()


def needs_csrf_check(request):
    if request.method not in ('GET', 'HEAD', 'OPTIONS'):
        return True
    return request.path.startswith(STATE_CHANGING_GET_PREFIXES)


# ---------------------------------------------------------------------------
# Authentication: optional API token and optional login (basic / proxy)
# ---------------------------------------------------------------------------

class AuthFailure:
    def __init__(self, status, message, headers=None):
        self.status = status
        self.message = message
        self.headers = headers or {}


_failures = defaultdict(deque)
_failures_lock = threading.Lock()


def _client_key(request):
    return request.remote_addr or 'unknown'


def _too_many_failures(request):
    now = time.monotonic()
    with _failures_lock:
        attempts = _failures[_client_key(request)]
        while attempts and now - attempts[0] > AUTH_FAILURE_WINDOW:
            attempts.popleft()
        return len(attempts) >= AUTH_FAILURE_LIMIT


def _record_failure(request):
    with _failures_lock:
        _failures[_client_key(request)].append(time.monotonic())


def reset_auth_failures():
    with _failures_lock:
        _failures.clear()


def provided_token(request):
    auth = request.headers.get('Authorization', '')
    if auth.lower().startswith('bearer '):
        return auth[7:].strip()
    return request.headers.get('X-API-Key', '').strip()


def _token_valid(request):
    token = api_token()
    given = provided_token(request)
    return bool(token and given) and hmac.compare_digest(given.encode(), token.encode())


def check_token(request):
    """API token check for API paths (used when no login mode is configured)."""
    token = api_token()
    if not token or not request.path.startswith(PROTECTED_PREFIXES):
        return True
    return _token_valid(request)


def _basic_credentials(request):
    auth = request.headers.get('Authorization', '')
    if not auth.lower().startswith('basic '):
        return None
    try:
        user, _, password = base64.b64decode(auth[6:].strip()).decode('utf-8').partition(':')
    except (ValueError, UnicodeDecodeError):
        return ('', '')
    return user, password


def _basic_ok(credentials):
    user = os.getenv('SPOTLIGHT_AUTH_USER', '')
    password = os.getenv('SPOTLIGHT_AUTH_PASSWORD', '')
    if not credentials or not user or not password:
        return False
    # Compare both, always, so timing does not reveal which one was wrong
    user_ok = hmac.compare_digest(credentials[0].encode(), user.encode())
    password_ok = hmac.compare_digest(credentials[1].encode(), password.encode())
    return user_ok and password_ok


def _from_trusted_proxy(request):
    try:
        client = ipaddress.ip_address((request.remote_addr or '').split('%')[0])
    except ValueError:
        return False
    for entry in _env_list('SPOTLIGHT_TRUSTED_PROXIES'):
        try:
            if client in ipaddress.ip_network(entry, strict=False):
                return True
        except ValueError:
            continue
    return False


def proxy_user(request):
    """Signed-in user reported by a trusted login proxy, or ''."""
    if not _from_trusted_proxy(request):
        return ''
    header = os.getenv('SPOTLIGHT_AUTH_HEADER', 'Remote-User').strip() or 'Remote-User'
    user = request.headers.get(header, '').strip()
    allowed = {u.lower() for u in _env_list('SPOTLIGHT_AUTH_ALLOWED_USERS')}
    if user and allowed and user.lower() not in allowed:
        return ''
    return user


def auth_config_error():
    """A human-readable problem with the login settings, or None."""
    mode = auth_mode()
    if mode in ('', 'none', 'off'):
        return None
    if mode == 'basic':
        if not os.getenv('SPOTLIGHT_AUTH_USER') or not os.getenv('SPOTLIGHT_AUTH_PASSWORD'):
            return 'SPOTLIGHT_AUTH=basic needs SPOTLIGHT_AUTH_USER and SPOTLIGHT_AUTH_PASSWORD'
        return None
    if mode == 'proxy':
        if not _env_list('SPOTLIGHT_TRUSTED_PROXIES'):
            return 'SPOTLIGHT_AUTH=proxy needs SPOTLIGHT_TRUSTED_PROXIES (IP or network of your login proxy)'
        return None
    return f"Unknown SPOTLIGHT_AUTH value {mode!r} (use basic or proxy)"


def check_access(request):
    """Return an AuthFailure when the request may not proceed, else None."""
    if request.path in PUBLIC_PATHS:
        return None
    mode = auth_mode()
    config_error = auth_config_error()
    if config_error:
        return AuthFailure(500, f'Login is misconfigured: {config_error}')   # fail closed
    if _too_many_failures(request):
        return AuthFailure(429, 'Too many failed login attempts, try again in a few minutes')

    if mode == 'basic':
        credentials = _basic_credentials(request)
        if _token_valid(request) or _basic_ok(credentials):
            return None
        if credentials is not None or provided_token(request):
            _record_failure(request)
        return AuthFailure(401, 'Login required',
                           {'WWW-Authenticate': 'Basic realm="Spotlight Storage", charset="UTF-8"'})

    if mode == 'proxy':
        if _token_valid(request) or proxy_user(request):
            return None
        if provided_token(request):
            _record_failure(request)
        return AuthFailure(401, 'Login required: open Spotlight Storage through your login proxy')

    # No login configured: only the optional API token protects the API
    if check_token(request):
        return None
    if provided_token(request):
        _record_failure(request)
    return AuthFailure(401, 'Missing or invalid API token', {'X-Spotlight-Auth': 'token'})


def startup_warnings():
    """Messages to print when the server starts."""
    warnings = []
    error = auth_config_error()
    if error:
        warnings.append(f'WARNING: {error}. All requests will be refused until this is fixed.')
    elif auth_mode() in ('', 'none', 'off') and not api_token():
        warnings.append('Note: no login and no API token configured. Anyone who can reach this server can '
                        'change your data. Fine on a trusted home network; set SPOTLIGHT_AUTH or '
                        'SPOTLIGHT_API_TOKEN before exposing it (e.g. through a reverse proxy).')
    return warnings


# ---------------------------------------------------------------------------
# WLED device addresses
# ---------------------------------------------------------------------------

_HOSTNAME_RE = re.compile(r'^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$',
                          re.IGNORECASE)


def normalize_device_host(value):
    """Return a clean IP address or host name for a WLED controller, or None.

    Rejects anything that could change the request target, such as
    "1.2.3.4@evil", "host/path", ports, schemes or whitespace.
    """
    if not isinstance(value, str):
        return None
    value = value.strip()
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        pass
    if _HOSTNAME_RE.match(value) and not value.replace('.', '').isdigit():
        return value.lower()
    return None


def public_wled_allowed():
    return os.getenv('SPOTLIGHT_ALLOW_PUBLIC_WLED', '').strip().lower() in ('1', 'true', 'yes', 'on')


def is_local_device_host(host):
    """WLED controllers live on the local network: private/loopback/link-local
    IPs, or local host names. Public addresses only with SPOTLIGHT_ALLOW_PUBLIC_WLED."""
    if public_wled_allowed():
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return is_local_hostname(host)
    return not ip.is_global and not ip.is_multicast and not ip.is_unspecified


def device_host_error(value):
    """(normalized host, None) or (None, error message) for a WLED address."""
    host = normalize_device_host(value)
    if host is None:
        return None, 'esp_ip must be a plain IP address or host name (e.g. 192.168.1.50 or wled-box.local)'
    if not is_local_device_host(host):
        return None, ('esp_ip must be a local address (private IP or a .local/.lan name). '
                      'Set SPOTLIGHT_ALLOW_PUBLIC_WLED=1 to allow other addresses.')
    return host, None


# ---------------------------------------------------------------------------
# Item links / image references
# ---------------------------------------------------------------------------

_RELATIVE_PATH_RE = re.compile(r'^(?!//)[A-Za-z0-9._~/%-]+$')


def is_http_url(value):
    try:
        parts = urlsplit(value)
    except ValueError:
        return False
    return parts.scheme in ('http', 'https') and bool(parts.hostname)


def is_safe_link(value):
    """Item 'shop' links: empty or an http(s) URL. Blocks javascript: etc."""
    return value in (None, '') or (isinstance(value, str) and is_http_url(value.strip()))


def is_safe_image_ref(value):
    """Item images: empty, an http(s) URL or a same-origin relative path."""
    if value in (None, ''):
        return True
    if not isinstance(value, str):
        return False
    value = value.strip()
    return is_http_url(value) or bool(_RELATIVE_PATH_RE.match(value))


# ---------------------------------------------------------------------------
# Image uploads
# ---------------------------------------------------------------------------

def detect_image_type(head):
    """Identify an image from its first bytes. SVG/HTML are deliberately not
    accepted because they can carry scripts."""
    if head.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'png'
    if head.startswith(b'\xff\xd8\xff'):
        return 'jpg'
    if head.startswith((b'GIF87a', b'GIF89a')):
        return 'gif'
    if head[:4] == b'RIFF' and head[8:12] == b'WEBP':
        return 'webp'
    return None


# ---------------------------------------------------------------------------
# Image proxy (SSRF protection)
# ---------------------------------------------------------------------------

class ProxyError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def _resolve(hostname):
    return {info[4][0] for info in socket.getaddrinfo(hostname, None)}


def public_address(hostname):
    """The address to connect to when every address of `hostname` is public,
    else None."""
    try:
        addresses = _resolve(hostname)
    except (socket.gaierror, UnicodeError, ValueError):
        return None
    if not addresses:
        return None
    for address in addresses:
        ip = ipaddress.ip_address(address.split('%')[0])
        if not ip.is_global or ip.is_multicast:
            return None
    return sorted(addresses)[0]


def is_public_host(hostname):
    """True only if every address the host resolves to is a public address."""
    return public_address(hostname) is not None


def check_public_url(url):
    """Validate an image URL and return the checked IP address to connect to."""
    try:
        parts = urlsplit(url)
    except ValueError:
        raise ProxyError(400, 'Invalid URL')
    if parts.scheme not in ('http', 'https') or not parts.hostname:
        raise ProxyError(400, 'Only http and https image URLs are allowed')
    if parts.username or parts.password:
        raise ProxyError(400, 'URLs with credentials are not allowed')
    address = public_address(parts.hostname)
    if address is None:
        raise ProxyError(403, 'Image host is not a public address')
    return address


def _pinned_adapter(address):
    """A requests adapter whose connections go to `address`, whatever DNS says
    later. Host header, TLS SNI and certificate checks still use the URL's host
    name, so the checked address is the one actually used (no DNS-rebinding race)."""
    from urllib3.connection import HTTPConnection, HTTPSConnection
    from urllib3.connectionpool import HTTPConnectionPool, HTTPSConnectionPool

    class PinnedConnectionMixin:
        def _new_conn(self):
            original = self._dns_host
            self._dns_host = address
            try:
                return super()._new_conn()
            finally:
                self._dns_host = original

    class PinnedHTTPConnection(PinnedConnectionMixin, HTTPConnection):
        pass

    class PinnedHTTPSConnection(PinnedConnectionMixin, HTTPSConnection):
        pass

    class PinnedHTTPPool(HTTPConnectionPool):
        ConnectionCls = PinnedHTTPConnection

    class PinnedHTTPSPool(HTTPSConnectionPool):
        ConnectionCls = PinnedHTTPSConnection

    class PinnedAdapter(HTTPAdapter):
        def init_poolmanager(self, *args, **kwargs):
            super().init_poolmanager(*args, **kwargs)
            self.poolmanager.pool_classes_by_scheme = {'http': PinnedHTTPPool, 'https': PinnedHTTPSPool}

    return PinnedAdapter()


def _pinned_get(url, address, **kwargs):
    session = requests.Session()
    session.trust_env = False            # an HTTP(S)_PROXY from the environment would bypass the pin
    adapter = _pinned_adapter(address)
    session.mount('http://', adapter)
    session.mount('https://', adapter)
    response = session.get(url, **kwargs)
    response._spotlight_session = session    # closed together with the response
    return response


def fetch_public_image(url):
    """Download an image from a public URL. Returns (bytes, content_type).

    Blocks private/loopback/link-local targets (also after redirects and DNS
    changes), limits size and time, and only passes through image content
    types (never SVG).
    """
    for _ in range(PROXY_MAX_REDIRECTS + 1):
        address = check_public_url(url)
        try:
            response = _pinned_get(url, address, stream=True, timeout=PROXY_TIMEOUT, allow_redirects=False)
        except requests.RequestException:
            raise ProxyError(502, 'Could not fetch image')
        try:
            if response.status_code in (301, 302, 303, 307, 308) and response.headers.get('Location'):
                url = urljoin(url, response.headers['Location'])
                continue
            if response.status_code != 200:
                raise ProxyError(502, f'Image server returned {response.status_code}')
            content_type = response.headers.get('Content-Type', '').split(';')[0].strip().lower()
            if not content_type.startswith('image/') or 'svg' in content_type:
                raise ProxyError(415, 'URL is not a supported image')
            declared = response.headers.get('Content-Length')
            if declared and declared.isdigit() and int(declared) > MAX_PROXY_IMAGE_BYTES:
                raise ProxyError(413, 'Image too large')
            body = bytearray()
            for chunk in response.iter_content(64 * 1024):
                body.extend(chunk)
                if len(body) > MAX_PROXY_IMAGE_BYTES:
                    raise ProxyError(413, 'Image too large')
            return bytes(body), content_type
        finally:
            response.close()
            session = getattr(response, '_spotlight_session', None)
            if session is not None:
                session.close()
    raise ProxyError(502, 'Too many redirects')
