#!/usr/bin/env node
/**
 * Backup Database Before Tests
 * 
 * This script creates a backup of the database before running attack tests.
 * It can be used as a pre-test hook or run manually.
 * 
 * Usage:
 *   node scripts/backup-db-before-tests.js
 * 
 * Or as a pre-test hook in package.json:
 *   "pretest": "node scripts/backup-db-before-tests.js"
 */

const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tickets.db');
const BACKUP_PATH = DB_PATH + '.backup';

console.log('='.repeat(60));
console.log('Database Backup Script for Attack Tests');
console.log('='.repeat(60));

// Check if database exists
if (!fs.existsSync(DB_PATH)) {
  console.log(`⚠️  Database file not found: ${DB_PATH}`);
  console.log('   Database will be created on first server start.');
  process.exit(0);
}

// Check if backup already exists
if (fs.existsSync(BACKUP_PATH)) {
  const stats = fs.statSync(BACKUP_PATH);
  const backupAge = Date.now() - stats.mtimeMs;
  const backupAgeHours = Math.floor(backupAge / (1000 * 60 * 60));
  
  console.log(`ℹ️  Existing backup found (${backupAgeHours} hours old)`);
  console.log(`   Backup path: ${BACKUP_PATH}`);
  
  // Ask if user wants to overwrite (in non-interactive mode, just overwrite)
  if (process.env.FORCE_BACKUP !== 'true') {
    console.log('   Use FORCE_BACKUP=true to overwrite existing backup');
  }
}

try {
  // Create backup
  fs.copyFileSync(DB_PATH, BACKUP_PATH);
  const stats = fs.statSync(BACKUP_PATH);
  
  console.log('✓ Database backed up successfully!');
  console.log(`  Backup path: ${BACKUP_PATH}`);
  console.log(`  Backup size: ${(stats.size / 1024).toFixed(2)} KB`);
  console.log(`  Backup time: ${new Date(stats.mtime).toLocaleString()}`);
  console.log('');
  console.log('You can now run attack tests safely.');
  console.log('To restore the database after tests, use:');
  console.log('  curl -X POST http://localhost:8080/admin/db/restore');
  console.log('  (requires admin login)');
  console.log('');
  console.log('Or manually restore:');
  console.log(`  cp ${BACKUP_PATH} ${DB_PATH}`);
  
  process.exit(0);
} catch (err) {
  console.error('✗ Error creating backup:', err.message);
  process.exit(1);
}

