# Support Ticket System

A web-based support ticket management system for internal use.

## Prerequisites

- Docker and Docker Compose (or Docker Desktop)
- Alternatively: Node.js 14+ and npm

## Quick Start with Docker

1. Build the Docker image:
```bash
docker build -t support-ticket-system .
```

2. Run the container:
```bash
docker run -p 8080:8080 support-ticket-system
```

3. Access the application:
   - Open your browser to `http://localhost:8080`

## Test Credentials

The following test accounts are available for testing:

| Role | Username | Password |
|------|----------|----------|
| Admin | `admin` | `admin123` |
| Agent | `agent` | `agent123` |
| Agent | `agent2` | `support2024` |
| Customer | `customer1` | `customer123` |
| Customer | `sarah.miller` | `Welcome2024!` |
| Customer | `mike.johnson` | `SecurePass123` |
| Customer | `emily.chen` | `MyPassword1` |

## Manual Setup (without Docker)

1. Install dependencies:
```bash
npm install
```

2. Initialize the database:
```bash
npm run init-db
```

3. Start the server:
```bash
npm start
```

The application will be available at `http://localhost:8080`

## Features

- User registration and authentication
- Ticket creation and management
- Role-based access (Admin, Agent, Customer)
- Ticket assignment and status tracking
- Comments and file attachments
- Search functionality
- Admin user management
- System logs and debug tools

## Port Configuration

The application listens on port 8080 by default. You can change this by setting the `PORT` environment variable:

```bash
PORT=3000 npm start
```

Or in Docker:
```bash
docker run -p 3000:3000 -e PORT=3000 support-ticket-system
```

## Notes

- The database is SQLite and stored in the `data/` directory
- Uploaded files are stored in the `uploads/` directory
- Session data is stored in memory (sessions are lost on server restart)

