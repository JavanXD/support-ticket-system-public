FROM node:18-alpine

WORKDIR /app

# Install zip utility for backup creation
RUN apk add --no-cache zip

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production && npm cache clean --force

# Copy application files
COPY . .

# Create necessary directories
RUN mkdir -p data uploads public backups

# Create .env file with secrets (these should be overridden via environment variables in production)
RUN echo "NODE_ENV=development" > .env && \
    echo "PORT=8080" >> .env && \
    echo "DB_PATH=./data/tickets.db" >> .env && \
    echo "APP_SECRET=super_secret_key_12345_change_in_production" >> .env && \
    echo "JWT_SECRET=my_jwt_secret_key_do_not_share" >> .env && \
    echo "SESSION_SECRET=session_secret_key_12345" >> .env && \
    echo "DEBUG=true" >> .env && \
    echo "ADMIN_USERNAME=admin" >> .env && \
    echo "ADMIN_PASSWORD=admin123" >> .env && \
    echo "AGENT_USERNAME=agent" >> .env && \
    echo "AGENT_PASSWORD=agent123" >> .env && \
    echo "CORS_ORIGIN=*" >> .env && \
    echo "ALLOW_DEBUG=true" >> .env

# Create backup.zip with password file
RUN echo "super_secret_backup_password_2024" > /tmp/password.txt && \
    cd /tmp && \
    zip backup.zip password.txt && \
    mv backup.zip /app/public/backup.zip && \
    rm password.txt

# Create a non-root user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 && \
    chown -R nodejs:nodejs /app

USER nodejs

# Expose port
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:8080/', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Initialize database and start server
CMD ["sh", "-c", "node scripts/init-db.js && node server.js"]

