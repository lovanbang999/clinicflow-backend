# Same major version as the server: pg_dump refuses a newer one
FROM postgres:17-alpine
RUN apk add --no-cache age rclone
ENV RCLONE_CONFIG=/config/rclone/rclone.conf
COPY backup.sh restore.sh schedule.sh /usr/local/bin/
ENTRYPOINT []
CMD ["schedule.sh"]
