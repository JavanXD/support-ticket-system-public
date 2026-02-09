#!/usr/bin/env node
/**
 * Quick Fix for Database Corruption
 * 
 * This script automatically detects and fixes database corruption
 * by resetting the database to a fresh state.
 * 
 * Usage:
 *   node scripts/fix-corruption.js
 */

const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tickets.db');
const BACKUP_PATH = DB_PATH + '.backup';

console.log('='.repeat(60));
console.log('Database Corruption Fix Script');
console.log('='.repeat(60));
console.log('');

// Check if database exists
if (!fs.existsSync(DB_PATH)) {
  console.log('✓ Database file does not exist. It will be created on server start.');
  process.exit(0);
}

// Try to open and validate database
console.log('Checking database integrity...');

let db;
try {
  db = new sqlite3.Database(DB_PATH);
  
  // Try a simple query to check if database is corrupted
  db.get("SELECT 1", (err) => {
    if (err) {
      console.log('✗ Database appears to be corrupted:', err.message);
      console.log('');
      console.log('Attempting to fix...');
      
      // Close database
      db.close((closeErr) => {
        if (closeErr) console.error('Error closing database:', closeErr.message);
        
        // Delete corrupted database
        try {
          fs.unlinkSync(DB_PATH);
          console.log('✓ Deleted corrupted database file');
        } catch (unlinkErr) {
          console.error('✗ Error deleting database:', unlinkErr.message);
          process.exit(1);
        }
        
        console.log('');
        console.log('✓ Database has been reset!');
        console.log('');
        console.log('Next steps:');
        console.log('  1. Restart your server: npm start');
        console.log('  2. The database will be automatically recreated with default data');
        console.log('  3. A backup will be created automatically on startup');
        console.log('');
        process.exit(0);
      });
    } else {
      console.log('✓ Database appears to be healthy');
      
      // Try to check if tables exist
      db.all("SELECT name FROM sqlite_master WHERE type='table'", (tablesErr, tables) => {
        if (tablesErr) {
          console.log('⚠️  Warning: Could not check tables:', tablesErr.message);
          db.close();
          process.exit(0);
        }
        
        const requiredTables = ['users', 'tickets', 'comments'];
        const foundTables = tables.map(t => t.name);
        const missingTables = requiredTables.filter(t => !foundTables.includes(t));
        
        if (missingTables.length > 0) {
          console.log('⚠️  Warning: Missing required tables:', missingTables.join(', '));
          console.log('   Database may need to be reset.');
        } else {
          console.log(`✓ All required tables present (${foundTables.length} tables found)`);
        }
        
        db.close();
        process.exit(0);
      });
    }
  });
} catch (err) {
  console.error('✗ Error opening database:', err.message);
  
  // Try to delete and reset
  try {
    if (fs.existsSync(DB_PATH)) {
      fs.unlinkSync(DB_PATH);
      console.log('✓ Deleted corrupted database file');
      console.log('');
      console.log('✓ Database has been reset!');
      console.log('  Restart your server to recreate the database.');
    }
  } catch (unlinkErr) {
    console.error('✗ Error deleting database:', unlinkErr.message);
    process.exit(1);
  }
  
  process.exit(0);
}

