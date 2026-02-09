#!/usr/bin/env node
/**
 * Fix Passwords Script
 * Resets all default user passwords to their correct values
 */

const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tickets.db');

console.log('Fixing user passwords...\n');

const db = new sqlite3.Database(DB_PATH);

// Default users with their correct passwords
const defaultUsers = [
  { username: 'admin', password: 'admin123' },
  { username: 'agent', password: 'agent123' },
  { username: 'customer1', password: 'customer123' },
  { username: 'sarah.miller', password: 'Welcome2024!' },
  { username: 'mike.johnson', password: 'SecurePass123' },
  { username: 'agent2', password: 'support2024' },
  { username: 'emily.chen', password: 'MyPassword1' }
];

let completed = 0;
const total = defaultUsers.length;

defaultUsers.forEach(user => {
  // Escape single quotes in password for SQL
  const escapedPassword = user.password.replace(/'/g, "''");
  
  // Check current password
  db.get(`SELECT password FROM users WHERE username = '${user.username}'`, (checkErr, row) => {
    if (checkErr) {
      console.error(`✗ Error checking ${user.username}:`, checkErr.message);
      completed++;
      if (completed === total) {
        db.close();
        process.exit(1);
      }
      return;
    }
    
    if (!row) {
      console.log(`⚠️  User ${user.username} does not exist`);
      completed++;
      if (completed === total) {
        db.close();
        process.exit(0);
      }
      return;
    }
    
    const currentPassword = row.password;
    const needsReset = currentPassword !== user.password;
    
    if (needsReset) {
      console.log(`  ${user.username}: "${currentPassword}" → "${user.password}"`);
      
      // Update password
      db.run(`UPDATE users SET password = '${escapedPassword}' WHERE username = '${user.username}'`, (updateErr) => {
        if (updateErr) {
          console.error(`✗ Error updating ${user.username}:`, updateErr.message);
        } else {
          console.log(`✓ Reset password for ${user.username}`);
        }
        completed++;
        if (completed === total) {
          console.log('\n✓ All passwords fixed!');
          db.close();
          process.exit(0);
        }
      });
    } else {
      console.log(`✓ ${user.username}: Password is already correct`);
      completed++;
      if (completed === total) {
        console.log('\n✓ All passwords are correct!');
        db.close();
        process.exit(0);
      }
    }
  });
});

