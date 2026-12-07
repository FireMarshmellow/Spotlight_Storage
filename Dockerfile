# Pinned by digest; Dependabot (docker ecosystem) keeps it up to date.
FROM python:3.15-alpine3.24@sha256:0f9552bb28711333da16915ec146f5e6bb44a7fdac9ced15dc17c2e0206346dd

# Metadata params
ARG VCS_REF
ARG BUILD_DATE

ENV SPOTLIGHT_VERSION=V4-2024.09.1dev
ENV SPOTLIGHT_DOCKER_VERSION=2024.09.2dev
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
WORKDIR /app
EXPOSE 5000

COPY requirements.txt ./

# su-exec lets the entrypoint drop root after fixing volume permissions.
# No bash/git/curl in the image: they are not needed at runtime.
RUN apk upgrade --no-cache && \
    apk add --no-cache su-exec && \
    pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt && \
    addgroup -S app && adduser -S -G app -H -h /app app

COPY . .

RUN sh ./setup.sh && \
    rm -f /app/setup.sh && \
    # Built-in languages kept outside static/ so a volume mounted over
    # static/translations (older compose files) cannot hide them
    cp -r /app/static/translations /app/translations-builtin && \
    mkdir -p /app/data /app/images /app/logs && \
    # Code stays owned by root (read-only for the app user); only the data
    # folders are writable, so a bug cannot be used to change the program
    chown -R app:app /app/data /app/images /app/logs && \
    echo "$(date "+%d.%m.%Y %T") Spotlight Storage Docker ${SPOTLIGHT_DOCKER_VERSION} Built from Spotlight Storage ${SPOTLIGHT_VERSION}" >> /build_date.info

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
    CMD wget -q -O /dev/null http://127.0.0.1:5000/healthz || exit 1

ENTRYPOINT ["/entrypoint.sh"]
