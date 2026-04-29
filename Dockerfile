ARG BUILD_FROM
FROM $BUILD_FROM

# Install Node.js for the web server
RUN apk add --no-cache nodejs npm

WORKDIR /app

# Copy studio files
COPY studio/ ./studio/
COPY server.js .
COPY package.json .

RUN npm install --production

# Copy run script
COPY run.sh /run.sh
RUN chmod +x /run.sh

CMD ["/run.sh"]
