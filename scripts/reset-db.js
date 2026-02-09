#!/usr/bin/env node
/**
 * Reset Database Script
 * Deletes the database file to allow fresh initialization
 */

const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tickets.db');

console.log('Resetting database...');

// Delete database file if it exists
if (fs.existsSync(DB_PATH)) {
  try {
    fs.unlinkSync(DB_PATH);
    console.log(`✓ Deleted database file: ${DB_PATH}`);
  } catch (err) {
    console.error(`✗ Error deleting database: ${err.message}`);
    process.exit(1);
  }
} else {
  console.log(`Database file not found: ${DB_PATH}`);
}

console.log('Database reset complete!');
console.log('Run "npm start" to reinitialize the database with default data.');

