FROM node@sha256:3d27e5c11e5786e309ec3e03f93ae536eb36e6e5eb3714d5eb3300a36157add0
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends orca dbus-x11 at-spi2-core xvfb xauth xdotool firefox-esr fonts-dejavu-core speech-dispatcher-espeak-ng openbox && rm -rf /var/lib/apt/lists/*
USER node
