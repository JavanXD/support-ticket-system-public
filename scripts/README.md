# Scripts Directory

This directory contains utility scripts for managing the support ticket system.

## Available Scripts

### Database Management

- **`init-db.js`** - Initialize the database with tables and sample data
  ```bash
  node scripts/init-db.js
  ```

- **`reset-db.js`** - Delete the database file to allow fresh initialization
  ```bash
  node scripts/reset-db.js
  ```

- **`backup-db-before-tests.js`** - Create a backup of the database before running tests
  ```bash
  node scripts/backup-db-before-tests.js
  ```

### Fix Scripts

- **`fix-passwords.js`** - Restore default user passwords to correct values
  ```bash
  node scripts/fix-passwords.js
  ```
  Useful when restoring default passwords after password resets.

- **`fix-corruption.js`** - Detect and fix database corruption
  ```bash
  node scripts/fix-corruption.js
  ```
  Automatically detects corruption and resets the database.

- **`fix-missing-tickets.js`** - Restore missing tickets after database reset
  ```bash
  node scripts/fix-missing-tickets.js
  ```
  Inserts sample tickets if they don't exist.

### Testing

- **`test-login.js`** - Test login functionality
  ```bash
  node scripts/test-login.js
  ```
  Verifies that login works with default credentials.

## Usage

All scripts can be run from the project root:

```bash
node scripts/<script-name>.js
```

## Notes

- Scripts use environment variables for configuration (e.g., `DB_PATH`)
- Most scripts will create necessary directories if they don't exist
- Scripts are designed to be safe and idempotent (can be run multiple times)

