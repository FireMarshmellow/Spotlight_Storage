"""Fixes from the security assessment: DNS rebinding, same-site requests,
optional login, WLED address/LED limits, input validation, upload cleanup."""
import base64
import json
import os
import secrets
import time

import pytest

import app as app_module
import db
import security
from conftest import make_esp, make_item

# Credentials are generated per test run: no fixed passwords in the repository
TEST_PASSWORD = secrets.token_urlsafe(16)
TEST_TOKEN = secrets.token_urlsafe(16)
WRONG = secrets.token_urlsafe(16)

ITEM = {'name': 'Part', 'link': '', 'image': '', 'position': '[1]', 'quantity': 1, 'ip': '10.0.0.5', 'tags': '[]'}


@pytest.fixture(autouse=True)
def clean_auth_env(monkeypatch):
    for name in ('SPOTLIGHT_AUTH', 'SPOTLIGHT_AUTH_USER', 'SPOTLIGHT_AUTH_PASSWORD', 'SPOTLIGHT_TRUSTED_PROXIES',
                 'SPOTLIGHT_AUTH_HEADER', 'SPOTLIGHT_AUTH_ALLOWED_USERS', 'SPOTLIGHT_ALLOW_PUBLIC_WLED',
                 'SPOTLIGHT_MAX_LEDS', 'SPOTLIGHT_MAX_UPLOADS_MB'):
        monkeypatch.delenv(name, raising=False)
    security.reset_auth_failures()
    yield
    security.reset_auth_failures()


# ------------------------------------------------------------- DNS rebinding

def test_dns_rebinding_host_is_rejected_by_default(client):
    rebinding = {'Host': 'rebind.attacker.example:5000', 'Origin': 'http://rebind.attacker.example:5000',
                 'Sec-Fetch-Site': 'same-origin'}
    assert client.get('/api/export', headers=rebinding).status_code == 400
    assert client.post('/api/esp/', headers=rebinding, json={}).status_code == 400


@pytest.mark.parametrize('host', ['192.168.1.20:5000', '127.0.0.1', '[fd00::1]:5000', 'localhost:5000',
                                  'nas', 'spotlight.local', 'storage.lan', 'box.home.arpa', 'srv.internal'])
def test_local_hosts_work_without_configuration(client, host):
    assert client.get('/api/items', headers={'Host': host}).status_code == 200


def test_reverse_proxy_domain_needs_to_be_allowed(client, monkeypatch):
    assert client.get('/api/items', headers={'Host': 'storage.example.com'}).status_code == 400
    monkeypatch.setenv('SPOTLIGHT_ALLOWED_HOSTS', 'storage.example.com')
    assert client.get('/api/items', headers={'Host': 'storage.example.com'}).status_code == 200


# ---------------------------------------------------------- same-site / CSRF

def test_same_site_requests_cannot_light_leds(client, wled):
    make_esp()
    make_item(name='Fuse')
    assert client.get('/api/find?q=fuse', headers={'Sec-Fetch-Site': 'same-site'}).status_code == 403
    assert client.post('/api/items', json=ITEM, headers={'Sec-Fetch-Site': 'same-site'}).status_code == 403
    assert wled.calls == []


# -------------------------------------------------------------- basic login

def _basic(user, password):
    return {'Authorization': 'Basic ' + base64.b64encode(f'{user}:{password}'.encode()).decode()}


@pytest.fixture
def basic_auth(monkeypatch):
    monkeypatch.setenv('SPOTLIGHT_AUTH', 'basic')
    monkeypatch.setenv('SPOTLIGHT_AUTH_USER', 'maker')
    monkeypatch.setenv('SPOTLIGHT_AUTH_PASSWORD', TEST_PASSWORD)


def test_basic_login_protects_page_and_api(client, basic_auth):
    for path in ('/', '/api/items', '/images/x.png'):
        resp = client.get(path)
        assert resp.status_code == 401
        assert resp.headers['WWW-Authenticate'].startswith('Basic')
    assert client.get('/', headers=_basic('maker', WRONG)).status_code == 401
    assert client.get('/', headers=_basic('maker', TEST_PASSWORD)).status_code == 200
    assert client.get('/api/items', headers=_basic('maker', TEST_PASSWORD)).status_code == 200


def test_health_check_works_without_login(client, basic_auth):
    assert client.get('/healthz').status_code == 200


def test_api_token_still_works_with_login(client, basic_auth, monkeypatch):
    monkeypatch.setenv('SPOTLIGHT_API_TOKEN', TEST_TOKEN)
    assert client.get('/api/items', headers={'Authorization': f'Bearer {TEST_TOKEN}'}).status_code == 200


def test_failed_logins_are_rate_limited(client, basic_auth):
    for _ in range(security.AUTH_FAILURE_LIMIT):
        assert client.get('/api/items', headers=_basic('maker', WRONG)).status_code == 401
    # Even the right password is refused for a while after too many failures
    assert client.get('/api/items', headers=_basic('maker', TEST_PASSWORD)).status_code == 429


def test_failed_tokens_are_rate_limited(client, monkeypatch):
    monkeypatch.setenv('SPOTLIGHT_API_TOKEN', TEST_TOKEN)
    for _ in range(security.AUTH_FAILURE_LIMIT):
        assert client.get('/api/items', headers={'X-API-Key': WRONG}).status_code == 401
    assert client.get('/api/items', headers={'X-API-Key': TEST_TOKEN}).status_code == 429


def test_misconfigured_login_fails_closed(client, monkeypatch):
    monkeypatch.setenv('SPOTLIGHT_AUTH', 'basic')          # no user/password set
    assert client.get('/').status_code == 500
    monkeypatch.setenv('SPOTLIGHT_AUTH', 'magic')
    assert client.get('/api/items').status_code == 500


# -------------------------------------------------------------- proxy login

@pytest.fixture
def proxy_auth(monkeypatch):
    monkeypatch.setenv('SPOTLIGHT_AUTH', 'proxy')
    monkeypatch.setenv('SPOTLIGHT_TRUSTED_PROXIES', '127.0.0.1/32,172.20.0.0/16')


def test_proxy_login_trusts_header_only_from_trusted_proxy(client, proxy_auth):
    assert client.get('/', headers={'Remote-User': 'maker'}).status_code == 200            # test client = 127.0.0.1
    assert client.get('/').status_code == 401                                                # no user header
    untrusted = {'REMOTE_ADDR': '192.168.1.50'}
    assert client.get('/', headers={'Remote-User': 'maker'}, environ_base=untrusted).status_code == 401


def test_proxy_login_custom_header_and_allowed_users(client, proxy_auth, monkeypatch):
    monkeypatch.setenv('SPOTLIGHT_AUTH_HEADER', 'X-Forwarded-Email')
    monkeypatch.setenv('SPOTLIGHT_AUTH_ALLOWED_USERS', 'me@example.com')
    assert client.get('/', headers={'X-Forwarded-Email': 'me@example.com'}).status_code == 200
    assert client.get('/', headers={'X-Forwarded-Email': 'other@example.com'}).status_code == 401
    assert client.get('/', headers={'Remote-User': 'me@example.com'}).status_code == 401


def test_proxy_login_needs_trusted_proxies(client, monkeypatch):
    monkeypatch.setenv('SPOTLIGHT_AUTH', 'proxy')
    assert client.get('/', headers={'Remote-User': 'maker'}).status_code == 500


# --------------------------------------------------------- WLED addresses

@pytest.mark.parametrize('address,ok', [
    ('192.168.1.50', True), ('10.0.0.5', True), ('100.64.1.2', True), ('fd00::5', True),
    ('wled-box.local', True), ('wled', True), ('8.8.8.8', False), ('wled.example.com', False),
])
def test_wled_nodes_must_be_local(client, address, ok):
    payload = {'name': 'Box', 'esp_ip': address, 'rows': 2, 'cols': 2}
    assert client.post('/api/esp/', json=payload).status_code == (201 if ok else 400)


def test_public_wled_can_be_allowed(client, monkeypatch):
    monkeypatch.setenv('SPOTLIGHT_ALLOW_PUBLIC_WLED', '1')
    assert client.post('/api/esp/', json={'name': 'Box', 'esp_ip': 'wled.example.com', 'rows': 2, 'cols': 2}).status_code == 201


def test_import_rejects_public_wled_addresses(client):
    backup = {'format': 'spotlight-storage-backup', 'version': 1, 'esps': [{'name': 'x', 'esp_ip': '8.8.8.8'}]}
    assert client.post('/api/import', json=backup).status_code == 400


def test_wled_requests_never_follow_redirects_and_skip_public_hosts(monkeypatch):
    seen = []

    class Reply:
        status_code = 200

        def raise_for_status(self):
            pass

        def json(self):
            return {'leds': {'count': 10}}

    monkeypatch.setattr(app_module.requests, 'post', lambda url, **kw: seen.append((url, kw)) or Reply())
    monkeypatch.setattr(app_module.requests, 'get', lambda url, **kw: seen.append((url, kw)) or Reply())
    app_module.send_request('10.0.0.5', {})
    app_module.get_total_leds('10.0.0.5')
    assert len(seen) == 2 and all(kw.get('allow_redirects') is False for _, kw in seen)
    app_module.send_request('8.8.8.8', {})
    assert len(seen) == 2


def test_device_reported_led_count_is_capped(monkeypatch):
    class Reply:
        def raise_for_status(self):
            pass

        def json(self):
            return {'leds': {'count': 10 ** 9}}

    monkeypatch.setattr(app_module.requests, 'get', lambda url, **kw: Reply())
    assert app_module.get_total_leds('10.0.0.5') == app_module.max_leds() < 10 ** 9
    monkeypatch.setenv('SPOTLIGHT_MAX_LEDS', '5000')
    assert app_module.get_total_leds('10.0.0.5') == 5000


# --------------------------------------------------------- input validation

@pytest.mark.parametrize('overrides', [
    {'position': '[0]'}, {'position': '["x"]'}, {'position': json.dumps(list(range(1, 10002)))},
    {'position': {'a': 1}}, {'tags': {'a': 1}}, {'tags': json.dumps(['x' * 51])},
    {'name': 'n' * 201}, {'article_number': 'a' * 101}, {'ip': ['10.0.0.5']},
])
def test_item_api_rejects_malformed_fields(client, overrides):
    assert client.post('/api/items', json={**ITEM, **overrides}).status_code == 400


def test_item_api_normalises_lenient_input(client):
    resp = client.post('/api/items', json={'name': 'Bolt', 'position': None, 'tags': 'not-json'})
    assert resp.status_code == 200          # missing fields get safe defaults instead of a 500
    item = db.get_item(resp.get_json()['id'])
    assert item['position'] == '[]' and json.loads(item['tags']) == ['not-json'] and item['quantity'] == 0
    assert client.get('/api/tags').status_code == 200


def test_bad_rows_already_in_the_database_do_not_break_the_api(client):
    conn = db.create_combined_db()
    conn.execute("INSERT INTO items (name, position, quantity, ip, tags) VALUES ('Old', NULL, 1, '', 'not json')")
    conn.execute("INSERT INTO settings (brightness, timeout, lightMode, colors, language) VALUES (50, 5, 'dark', 'garbage', 'en')")
    conn.commit()
    conn.close()
    assert client.get('/api/tags').status_code == 200
    assert client.get('/api/settings').get_json()['colors'] == [db.DEFAULT_STANDBY_COLOR, db.DEFAULT_FRONT_COLOR,
                                                                db.DEFAULT_BACK_COLOR]


def test_settings_reject_unknown_mode_and_language(client):
    good = {'brightness': 50, 'timeout': 5, 'lightMode': 'dark', 'colors': ['#000000', '#00ff00', '#0000ff'],
            'language': 'en-GB'}
    assert client.post('/api/settings', json=good).status_code == 200
    assert client.post('/api/settings', json={**good, 'lightMode': '<script>'}).status_code == 400
    assert client.post('/api/settings', json={**good, 'language': '../../etc'}).status_code == 400


def test_import_validates_settings_and_items(client):
    bad_settings = {'format': 'spotlight-storage-backup', 'version': 1, 'settings': {'colors': 'not json'}}
    assert client.post('/api/import', json=bad_settings).status_code == 400
    assert client.get('/api/settings').status_code == 200
    bad_item = {'format': 'spotlight-storage-backup', 'version': 1, 'items': [{'name': 'x', 'position': '[-5]'}]}
    assert client.post('/api/import', json=bad_item).status_code == 400
    assert db.read_items() == []


# ------------------------------------------------------------------ uploads

PNG = b'\x89PNG\r\n\x1a\n' + b'\x00' * 32


def test_unused_uploads_are_removed(client, tmp_path, monkeypatch):
    monkeypatch.setitem(app_module.app.config, 'UPLOAD_FOLDER', str(tmp_path))
    used, unused, fresh = (tmp_path / f'{c * 32}.png' for c in 'abc')
    for path in (used, unused, fresh):
        path.write_bytes(PNG)
    old = time.time() - 7200
    os.utime(used, (old, old))
    os.utime(unused, (old, old))
    make_item(image=f'/images/{used.name}')
    assert app_module.cleanup_unused_uploads() == 1
    assert used.exists() and fresh.exists() and not unused.exists()


def test_upload_storage_quota(client, tmp_path, monkeypatch):
    import io
    monkeypatch.setitem(app_module.app.config, 'UPLOAD_FOLDER', str(tmp_path))
    monkeypatch.setenv('SPOTLIGHT_MAX_UPLOADS_MB', '1')
    keep = tmp_path / ('d' * 32 + '.png')
    keep.write_bytes(PNG + b'\x00' * (1024 * 1024))
    make_item(image=f'/images/{keep.name}')
    resp = client.post('/upload', data={'file': (io.BytesIO(PNG), 'x.png')}, content_type='multipart/form-data')
    assert resp.status_code == 507


# ------------------------------------------------------------------ headers

def test_extra_security_headers_and_local_scripts_only(client):
    resp = client.get('/')
    assert resp.headers['Cross-Origin-Opener-Policy'] == 'same-origin'
    assert 'camera=()' in resp.headers['Permissions-Policy']
    assert "script-src 'self';" in resp.headers['Content-Security-Policy']


# ------------------------------------------------- locate: is the box there?

def test_locate_reports_an_unreachable_box(client, wled, monkeypatch):
    monkeypatch.setattr(app_module, 'wled_reachable', lambda ip: False)
    make_esp(name='Shelf A')
    item_id = make_item()
    for resp in (client.post(f'/api/items/{item_id}', data={'action': 'locate'}),
                 client.post(f'/api/items/{item_id}/locate'),
                 client.post('/test_lights', json={'10.0.0.5': [1]})):
        assert resp.status_code == 503
        assert resp.get_json()['code'] == 'wled_unreachable' and resp.get_json()['box'] == 'Shelf A'
    assert wled.calls == []          # nothing queued, nothing pretended


def test_reachability_probe_is_cached_only_when_positive(monkeypatch):
    probes = []

    class Reply:
        status_code = 200

    def fake_get(url, **kwargs):
        probes.append(url)
        assert kwargs.get('timeout') and kwargs.get('allow_redirects') is False
        if fail:
            raise app_module.requests.ConnectionError('offline')
        return Reply()

    monkeypatch.setattr(app_module.requests, 'get', fake_get)
    fail = True
    assert app_module.wled_reachable('10.0.0.5') is False
    assert app_module.wled_reachable('10.0.0.5') is False     # offline is re-checked every time
    assert len(probes) == 2
    fail = False
    assert app_module.wled_reachable('10.0.0.5') is True
    assert app_module.wled_reachable('10.0.0.5') is True      # answered recently: no new probe
    assert len(probes) == 3
    app_module.remember_wled_status('10.0.0.5', False)        # a failed LED request
    assert app_module.wled_reachable('10.0.0.5') is True and len(probes) == 4
    assert app_module.wled_reachable('8.8.8.8') is False and len(probes) == 4   # public: never contacted
