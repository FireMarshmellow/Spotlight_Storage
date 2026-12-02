# WLED simulator: pretends to be an ESP32 running WLED so Spotlight Storage
# can be tested without hardware. See README.md in this folder.
FROM python:3.13-alpine3.24@sha256:9ef1a599f863231c3d91e941389bfdc4a2d6070557243d54df1a4e57015b960e

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=80

WORKDIR /sim
COPY server.py index.html ./

# Runs unprivileged; Docker lets containers bind port 80 without root.
RUN adduser -S -H -h /sim sim && mkdir -p /data && chown sim /data
USER sim

EXPOSE 80
VOLUME /data

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
    CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/json/info" || exit 1

CMD ["python", "server.py"]
