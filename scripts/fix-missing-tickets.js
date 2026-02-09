#!/usr/bin/env node
/**
 * Fix Missing Tickets Script
 * Inserts sample tickets if they don't exist
 */

const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tickets.db');

console.log('Checking for missing tickets...');

const db = new sqlite3.Database(DB_PATH);

// Check ticket count
db.get("SELECT COUNT(*) as count FROM tickets", (err, row) => {
  if (err) {
    console.error('Error checking tickets:', err);
    db.close();
    process.exit(1);
  }

  if (row.count > 0) {
    console.log(`✓ Tickets already exist (${row.count} tickets)`);
    db.close();
    process.exit(0);
  }

  console.log('No tickets found. Inserting sample tickets...');

  // Get user IDs by username
  db.all("SELECT id, username FROM users WHERE username IN ('admin', 'agent', 'customer1', 'sarah.miller', 'mike.johnson', 'agent2', 'emily.chen')", (err, users) => {
    if (err) {
      console.error('Error fetching users:', err);
      db.close();
      process.exit(1);
    }

    if (!users || users.length === 0) {
      console.error('No default users found. Please run database initialization first.');
      db.close();
      process.exit(1);
    }

    // Create user ID map
    const userMap = {};
    users.forEach(u => {
      userMap[u.username] = u.id;
    });

    const adminId = userMap['admin'] || null;
    const agentId = userMap['agent'] || null;
    const customer1Id = userMap['customer1'] || null;
    const sarahId = userMap['sarah.miller'] || null;
    const mikeId = userMap['mike.johnson'] || null;
    const agent2Id = userMap['agent2'] || null;
    const emilyId = userMap['emily.chen'] || null;

    if (!customer1Id || !agentId) {
      console.error('Required users (customer1, agent) not found. Cannot insert tickets.');
      db.close();
      process.exit(1);
    }

    // Insert sample tickets
    db.run(`INSERT INTO tickets (title, description, priority, created_by, status, assigned_to, created_at) VALUES 
      ('Unable to access email account', 'I have been unable to log into my company email account for the past 2 days. I keep getting an authentication error. I have tried resetting my password but the issue persists.', 'high', ${customer1Id}, 'open', NULL, datetime('now', '-2 days')),
      ('Printer not responding on network', 'The office printer on the 3rd floor is not responding when I try to print documents. Other users seem to be able to print fine. I have restarted my computer and checked the network connection.', 'medium', ${customer1Id}, 'in_progress', ${agentId}, datetime('now', '-5 days')),
      ('Email signature template update', 'Our company email signature template needs to be updated with the new logo and contact information. All users should receive the updated template by end of week.', 'low', ${customer1Id}, 'resolved', ${agent2Id || 'NULL'}, datetime('now', '-8 days')),
      ('Request for additional software installation', 'I need to have Microsoft Project installed on my workstation for an upcoming project. I have already received approval from my manager. Please schedule the installation at your earliest convenience.', 'medium', ${customer1Id}, 'open', NULL, datetime('now', '-1 day')),
      ('Shared drive access permission issue', 'I am unable to access the Marketing shared drive folder. I was able to access it last week, but now I get a permission denied error. My manager confirmed I should have access to this folder.', 'medium', ${customer1Id}, 'in_progress', ${agentId}, datetime('now', '-3 days')),
      ('Monitor display resolution problem', 'My external monitor is not displaying at the correct resolution. It should be 1920x1080 but is stuck at 1280x1024. I have tried different cables and ports but the issue persists.', 'low', ${customer1Id}, 'resolved', ${agentId}, datetime('now', '-6 days')),
      ('VPN connection timeout issues', 'When connecting to the corporate VPN, I experience frequent timeouts after about 10 minutes of use. This is affecting my ability to access remote files. I am using Windows 11 and the latest VPN client version.', 'high', ${sarahId || 'NULL'}, 'open', NULL, datetime('now', '-1 day')),
      ('Software license renewal request', 'Our department needs to renew licenses for Adobe Creative Suite. We currently have 15 licenses that expire at the end of the month. Please process the renewal and provide updated license keys.', 'medium', ${sarahId || 'NULL'}, 'resolved', ${agentId}, datetime('now', '-10 days')),
      ('Server performance degradation', 'The application server has been experiencing slow response times during peak hours (10 AM - 2 PM). Response times have increased from 200ms to over 2 seconds. This is affecting user productivity.', 'high', ${sarahId || 'NULL'}, 'in_progress', ${agentId}, datetime('now', '-6 hours')),
      ('Laptop screen flickering', 'My work laptop screen has started flickering intermittently, especially when the brightness is above 50%. This makes it difficult to work. The laptop is a Dell Latitude 7420, purchased 18 months ago.', 'high', ${mikeId || 'NULL'}, 'open', NULL, datetime('now', '-3 days')),
      ('Access request for new employee', 'We have a new team member starting next Monday and need to set up their accounts. They will need: email, VPN access, access to the shared drive, and licenses for Microsoft Office and our project management tool.', 'medium', ${mikeId || 'NULL'}, 'in_progress', ${agent2Id || 'NULL'}, datetime('now', '-7 days')),
      ('Request for backup storage increase', 'My department needs additional cloud storage space. We are currently at 95% capacity and need an additional 500GB to accommodate upcoming project files.', 'medium', ${mikeId || 'NULL'}, 'open', NULL, datetime('now', '-2 days')),
      ('Password reset for multiple accounts', 'I need to reset passwords for 3 user accounts that have been locked due to failed login attempts. Users: jsmith, bwilliams, and rthompson.', 'low', ${agentId}, 'resolved', ${agentId}, datetime('now', '-12 days')),
      ('Database backup verification', 'Can you verify that the nightly database backups completed successfully for the past week? I want to ensure our backup system is working correctly before the monthly audit.', 'medium', ${agent2Id || 'NULL'}, 'open', NULL, datetime('now', '-1 day')),
      ('WiFi connectivity issues in conference room', 'The WiFi signal in Conference Room B is very weak and drops frequently during meetings. This has been reported by multiple users. We have an important client presentation scheduled there next week.', 'high', ${emilyId || 'NULL'}, 'open', NULL, datetime('now', '-4 hours')),
      ('Request for mobile device setup', 'I need help setting up my new company iPhone with email, calendar, and VPN access. I have the device but need assistance with the configuration.', 'medium', ${emilyId || 'NULL'}, 'in_progress', ${agent2Id || 'NULL'}, datetime('now', '-2 days')),
      ('Application crash on startup', 'The accounting software crashes immediately upon startup. I have tried reinstalling it but the issue persists. Error message: "Application has stopped responding".', 'high', ${emilyId || 'NULL'}, 'open', NULL, datetime('now', '-5 hours')),
      ('Software update deployment', 'We need to deploy Windows security updates to all company laptops. There are approximately 120 devices that need updating. Please schedule this for the next maintenance window.', 'medium', ${agentId}, 'closed', ${agentId}, datetime('now', '-15 days'))`, function(err) {
      if (err) {
        console.error('Error inserting tickets:', err);
        db.close();
        process.exit(1);
      }

      console.log(`✓ Successfully inserted ${this.changes} tickets!`);
      
      // Count tickets now
      db.get("SELECT COUNT(*) as count FROM tickets", (err, row) => {
        if (err) {
          console.error('Error counting tickets:', err);
        } else {
          console.log(`✓ Total tickets in database: ${row.count}`);
        }
        db.close();
        process.exit(0);
      });
    });
  });
});

