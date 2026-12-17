# Nextcloud with what Deliver's derived media needs: ffmpeg for Proxies,
# Thumbnail Strips and Waveforms, and the VAAPI drivers for an Intel or AMD
# GPU. Without ffmpeg Deliver still works; it just makes no derived media.
# BASE_IMAGE names the same image under another registry (CI pulls from a mirror).
ARG BASE_IMAGE=nextcloud
ARG NEXTCLOUD_VERSION=33
FROM ${BASE_IMAGE}:${NEXTCLOUD_VERSION}-apache

RUN apt-get update \
	&& apt-get install -y --no-install-recommends ffmpeg va-driver-all vainfo \
	&& rm -rf /var/lib/apt/lists/*

# Team folders (groupfolders) for the tests of a Project in a group folder, only
# when GROUPFOLDERS_VERSION is set (the dev compose does; the deploy example does
# not). It goes into /usr/src/nextcloud/apps, which the entrypoint copies into the
# instance on install, so no app store is needed; it ships disabled
# (`occ app:enable groupfolders`). A release fits one Nextcloud major only:
# 21.x for 33, 22.x for 34.
# GitHub answers CI runners now and then with a 403 or a download that stalls
# and breaks off, so it is fetched to a file, tried again and only then unpacked.
ARG GROUPFOLDERS_VERSION=
RUN if [ -n "$GROUPFOLDERS_VERSION" ]; then \
		curl -fsSL --retry 5 --retry-all-errors --connect-timeout 20 --speed-limit 10000 --speed-time 30 \
			-o /tmp/groupfolders.tar.gz \
			"https://github.com/nextcloud-releases/groupfolders/releases/download/v${GROUPFOLDERS_VERSION}/groupfolders-v${GROUPFOLDERS_VERSION}.tar.gz" \
		&& tar -xzf /tmp/groupfolders.tar.gz -C /usr/src/nextcloud/apps \
		&& rm /tmp/groupfolders.tar.gz; \
	fi

# The group that owns /dev/dri/renderD128 on the host (`stat -c %g /dev/dri/renderD128`).
# Apache and cron drop to www-data, which loses groups added by compose,
# so www-data joins a group with the host's id here.
ARG RENDER_GID=992
RUN getent group "$RENDER_GID" >/dev/null || groupadd --gid "$RENDER_GID" hostrender \
	&& usermod --append --groups "$(getent group "$RENDER_GID" | cut -d: -f1)" www-data

# Apache takes a connection on Linux only once its first data comes (TCP_DEFER_ACCEPT). Docker's port proxy probes a
# connection that stays silent for 15 s, and a browser opens connections ahead of need: a request sent on one of those
# after that waited about 13 s for an answer (#406). Taking every connection at once, Apache answers it straight away.
RUN echo 'AcceptFilter http none' > /etc/apache2/conf-available/accept-at-once.conf \
	&& a2enconf accept-at-once
