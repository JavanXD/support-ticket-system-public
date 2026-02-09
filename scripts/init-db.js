const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tickets.db');

// Ensure data directory exists
const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

function initDatabase(db, callback) {
  // Create tables
  db.serialize(() => {
    // Users table - passwords stored in plaintext
    db.run(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      email TEXT,
      role TEXT DEFAULT 'customer',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Tickets table
    db.run(`CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      priority TEXT DEFAULT 'medium',
      status TEXT DEFAULT 'open',
      created_by INTEGER,
      assigned_to INTEGER,
      attachment TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id),
      FOREIGN KEY (assigned_to) REFERENCES users(id)
    )`);

    // Comments table
    db.run(`CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER,
      user_id INTEGER,
      comment TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (ticket_id) REFERENCES tickets(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    // FAQ table
    db.run(`CREATE TABLE IF NOT EXISTS faq (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT,
      answer TEXT,
      category TEXT
    )`);

    // Audit logs table
    db.run(`CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      action TEXT NOT NULL,
      user_id INTEGER,
      username TEXT,
      ip_address TEXT,
      user_agent TEXT,
      details TEXT,
      status TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    // Attachments table for multiple attachments per ticket
    db.run(`CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL,
      filename TEXT NOT NULL,
      original_filename TEXT,
      file_size INTEGER,
      uploaded_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
      FOREIGN KEY (uploaded_by) REFERENCES users(id)
    )`);

    // Seed default users and sample data
    // Check if users exist first
    db.get("SELECT COUNT(*) as count FROM users", (err, row) => {
      if (err) {
        console.error('Error checking users:', err);
        return callback();
      }

      // Insert users if they don't exist
      if (row.count === 0) {
        // Insert default users with plaintext passwords
        db.run(`INSERT INTO users (username, password, email, role) VALUES 
          ('admin', 'admin123', 'admin@supporttickets.local', 'admin'),
          ('agent', 'agent123', 'agent@supporttickets.local', 'agent'),
          ('customer1', 'customer123', 'john.doe@company.com', 'customer'),
          ('sarah.miller', 'Welcome2024!', 'sarah.miller@techcorp.com', 'customer'),
          ('mike.johnson', 'SecurePass123', 'mike.johnson@business.com', 'customer'),
          ('agent2', 'support2024', 'jane.smith@supporttickets.local', 'agent'),
          ('emily.chen', 'MyPassword1', 'emily.chen@startup.io', 'customer'),
          ('dave.404', 'NotFound404', 'dave.404@company.com', 'customer')`, function(err) {
          if (err) {
            console.error('Error inserting users:', err);
            return callback();
          }

          resetDefaultPasswords(db, () => {
            insertSampleTicketsAndData(db, callback);
          });
        });
      } else {
        // Users exist, but ensure default users have correct passwords
        // Reset passwords for default users to ensure they're correct after attacks
        console.log('⚠️  Users already exist. Resetting passwords to ensure they are correct...');
        resetDefaultPasswords(db, () => {
          // Users exist, but check if tickets/comments/FAQ need to be inserted
          insertSampleTicketsAndData(db, callback);
        });
      }
    });
  });
}

// Helper function to reset default user passwords
function resetDefaultPasswords(db, callback) {
  console.log('🔐 Resetting default user passwords to correct values...');
  // Define default users with their correct passwords
  const defaultUsers = [
    { username: 'admin', password: 'admin123', email: 'admin@supporttickets.local', role: 'admin' },
    { username: 'agent', password: 'agent123', email: 'agent@supporttickets.local', role: 'agent' },
    { username: 'customer1', password: 'customer123', email: 'john.doe@company.com', role: 'customer' },
    { username: 'sarah.miller', password: 'Welcome2024!', email: 'sarah.miller@techcorp.com', role: 'customer' },
    { username: 'mike.johnson', password: 'SecurePass123', email: 'mike.johnson@business.com', role: 'customer' },
    { username: 'agent2', password: 'support2024', email: 'jane.smith@supporttickets.local', role: 'agent' },
    { username: 'emily.chen', password: 'MyPassword1', email: 'emily.chen@startup.io', role: 'customer' },
    { username: 'dave.404', password: 'NotFound404', email: 'dave.404@company.com', role: 'customer' }
  ];
  
  let completed = 0;
  const total = defaultUsers.length;
  
  if (total === 0) {
    return callback();
  }
  
  defaultUsers.forEach(user => {
    // Check if user exists
    db.get(`SELECT id FROM users WHERE username = '${user.username}'`, (err, existing) => {
      if (err) {
        console.error(`Error checking user ${user.username}:`, err);
        completed++;
        if (completed === total) callback();
        return;
      }
      
      if (existing) {
        // User exists, update password to ensure it's correct
        const escapedPassword = user.password.replace(/'/g, "''");
        db.run(`UPDATE users SET password = '${escapedPassword}' WHERE username = '${user.username}'`, function(updateErr) {
          if (updateErr) {
            console.error(`Error updating password for ${user.username}:`, updateErr.message);
          } else {
            if (this.changes > 0) {
              console.log(`✓ Reset password for ${user.username}`);
            } else {
              console.log(`⚠️  Password update for ${user.username} affected 0 rows`);
            }
          }
          completed++;
          if (completed === total) {
            console.log('✓ Password reset complete');
            callback();
          }
        });
      } else {
        // User doesn't exist, insert them
        db.run(`INSERT INTO users (username, password, email, role) VALUES ('${user.username}', '${user.password.replace(/'/g, "''")}', '${user.email}', '${user.role}')`, (insertErr) => {
          if (insertErr) {
            console.error(`Error inserting user ${user.username}:`, insertErr);
          } else {
            console.log(`✓ Created user ${user.username}`);
          }
          completed++;
          if (completed === total) callback();
        });
      }
    });
  });
}

// Helper function to insert sample tickets, comments, and FAQ
function insertSampleTicketsAndData(db, callback) {
  // Check if tickets exist
  db.get("SELECT COUNT(*) as count FROM tickets", (err, row) => {
    if (err) {
      console.error('Error checking tickets:', err);
      return callback();
    }

    if (row.count === 0) {
      // Get user IDs for ticket creation (need to query by username since IDs might vary)
      db.all("SELECT id, username FROM users WHERE username IN ('admin', 'agent', 'customer1', 'sarah.miller', 'mike.johnson', 'agent2', 'emily.chen', 'dave.404')", (err, users) => {
        if (err) {
          console.error('Error fetching users for tickets:', err);
          return callback();
        }

        // Create user ID map
        const userMap = {};
        users.forEach(u => {
          userMap[u.username] = u.id;
        });

        // Use default IDs if users exist, or use NULL
        const adminId = userMap['admin'] || 1;
        const agentId = userMap['agent'] || 2;
        const customer1Id = userMap['customer1'] || 3;
        const sarahId = userMap['sarah.miller'] || 4;
        const mikeId = userMap['mike.johnson'] || 5;
        const agent2Id = userMap['agent2'] || 6;
        const emilyId = userMap['emily.chen'] || 7;
        const dave404Id = userMap['dave.404'] || 8;

        // Insert realistic sample tickets
        db.run(`INSERT INTO tickets (title, description, priority, created_by, status, assigned_to, created_at) VALUES 
          ('Unable to access email account', 'I have been unable to log into my company email account for the past 2 days. I keep getting an authentication error. I have tried resetting my password but the issue persists.', 'high', ${customer1Id}, 'open', NULL, datetime('now', '-2 days')),
          ('Printer not responding on network', 'The office printer on the 3rd floor is not responding when I try to print documents. Other users seem to be able to print fine. I have restarted my computer and checked the network connection.', 'medium', ${customer1Id}, 'in_progress', ${agentId}, datetime('now', '-5 days')),
          ('Email signature template update', 'Our company email signature template needs to be updated with the new logo and contact information. All users should receive the updated template by end of week.', 'low', ${customer1Id}, 'resolved', ${agent2Id}, datetime('now', '-8 days')),
          ('Request for additional software installation', 'I need to have Microsoft Project installed on my workstation for an upcoming project. I have already received approval from my manager. Please schedule the installation at your earliest convenience.', 'medium', ${customer1Id}, 'open', NULL, datetime('now', '-1 day')),
          ('Shared drive access permission issue', 'I am unable to access the Marketing shared drive folder. I was able to access it last week, but now I get a permission denied error. My manager confirmed I should have access to this folder.', 'medium', ${customer1Id}, 'in_progress', ${agentId}, datetime('now', '-3 days')),
          ('Monitor display resolution problem', 'My external monitor is not displaying at the correct resolution. It should be 1920x1080 but is stuck at 1280x1024. I have tried different cables and ports but the issue persists.', 'low', ${customer1Id}, 'resolved', ${agentId}, datetime('now', '-6 days')),
          ('VPN connection timeout issues', 'When connecting to the corporate VPN, I experience frequent timeouts after about 10 minutes of use. This is affecting my ability to access remote files. I am using Windows 11 and the latest VPN client version.', 'high', ${sarahId}, 'open', NULL, datetime('now', '-1 day')),
          ('Software license renewal request', 'Our department needs to renew licenses for Adobe Creative Suite. We currently have 15 licenses that expire at the end of the month. Please process the renewal and provide updated license keys.', 'medium', ${sarahId}, 'resolved', ${agentId}, datetime('now', '-10 days')),
          ('Server performance degradation', 'The application server has been experiencing slow response times during peak hours (10 AM - 2 PM). Response times have increased from 200ms to over 2 seconds. This is affecting user productivity.', 'high', ${sarahId}, 'in_progress', ${agentId}, datetime('now', '-6 hours')),
          ('Laptop screen flickering', 'My work laptop screen has started flickering intermittently, especially when the brightness is above 50%. This makes it difficult to work. The laptop is a Dell Latitude 7420, purchased 18 months ago.', 'high', ${mikeId}, 'open', NULL, datetime('now', '-3 days')),
          ('Access request for new employee', 'We have a new team member starting next Monday and need to set up their accounts. They will need: email, VPN access, access to the shared drive, and licenses for Microsoft Office and our project management tool.', 'medium', ${mikeId}, 'in_progress', ${agent2Id}, datetime('now', '-7 days')),
          ('Request for backup storage increase', 'My department needs additional cloud storage space. We are currently at 95% capacity and need an additional 500GB to accommodate upcoming project files.', 'medium', ${mikeId}, 'open', NULL, datetime('now', '-2 days')),
          ('Password reset for multiple accounts', 'I need to reset passwords for 3 user accounts that have been locked due to failed login attempts. Users: jsmith, bwilliams, and rthompson.', 'low', ${agentId}, 'resolved', ${agentId}, datetime('now', '-12 days')),
          ('Database backup verification', 'Can you verify that the nightly database backups completed successfully for the past week? I want to ensure our backup system is working correctly before the monthly audit.', 'medium', ${agent2Id}, 'open', NULL, datetime('now', '-1 day')),
          ('WiFi connectivity issues in conference room', 'The WiFi signal in Conference Room B is very weak and drops frequently during meetings. This has been reported by multiple users. We have an important client presentation scheduled there next week.', 'high', ${emilyId}, 'open', NULL, datetime('now', '-4 hours')),
          ('Request for mobile device setup', 'I need help setting up my new company iPhone with email, calendar, and VPN access. I have the device but need assistance with the configuration.', 'medium', ${emilyId}, 'in_progress', ${agent2Id}, datetime('now', '-2 days')),
          ('Application crash on startup', 'The accounting software crashes immediately upon startup. I have tried reinstalling it but the issue persists. Error message: "Application has stopped responding".', 'high', ${emilyId}, 'open', NULL, datetime('now', '-5 hours')),
          ('Software update deployment', 'We need to deploy Windows security updates to all company laptops. There are approximately 120 devices that need updating. Please schedule this for the next maintenance window.', 'medium', ${agentId}, 'closed', ${agentId}, datetime('now', '-15 days')),
          ('Coffee machine displaying error 418', 'The office coffee machine is showing error code 418 "I''m a teapot" and refuses to brew coffee. This is clearly a critical issue affecting team productivity. Please escalate immediately.', 'high', ${dave404Id}, 'open', NULL, datetime('now', '-1 day')),
          ('Request to install software that doesn''t exist', 'I need to install "Adobe Reader Pro Enterprise Edition 2025" on my computer. I saw it mentioned in an email and it sounds important. Can you send me the download link?', 'medium', ${dave404Id}, 'resolved', ${agentId}, datetime('now', '-3 days')),
          ('Computer making beeping sounds', 'My computer keeps making beeping sounds. It beeps once when I turn it on, then twice after 5 minutes, then three times after 10 minutes. I think it''s trying to communicate with me. Should I beep back?', 'low', ${dave404Id}, 'in_progress', ${agent2Id}, datetime('now', '-2 days')),
          ('Mouse cursor moving on its own', 'My mouse cursor keeps moving to the top-left corner of the screen every time I try to click something. I''ve tried unplugging the mouse, but it still happens. Is my computer haunted?', 'medium', ${dave404Id}, 'open', NULL, datetime('now', '-4 hours')),
          ('Request to increase internet speed to 1.21 gigawatts', 'I need faster internet for my project. Can you upgrade my connection to 1.21 gigawatts? I saw this speed mentioned in a documentary and it seems like the industry standard.', 'high', ${dave404Id}, 'resolved', ${agentId}, datetime('now', '-7 days')),
          ('Keyboard typing in reverse', 'My keyboard is typing everything backwards. When I type "hello" it shows "olleh". I tried turning it upside down but that didn''t help. Please fix ASAP.', 'medium', ${dave404Id}, 'open', NULL, datetime('now', '-6 hours'))`, function(err) {
            if (err) {
              console.error('Error inserting tickets:', err);
              return callback();
            }

            // Get the inserted ticket IDs for comments
            db.all("SELECT id FROM tickets ORDER BY id", (err, tickets) => {
              if (err || !tickets || tickets.length === 0) {
                console.error('Error fetching tickets for comments:', err);
                return insertFAQ(db, callback);
              }

              const ticketIds = tickets.map(t => t.id);
              
              // Insert realistic comments
              db.run(`INSERT INTO comments (ticket_id, user_id, comment, created_at) VALUES 
                (${ticketIds[1] || 2}, ${agentId}, 'I have checked the printer queue and there are no stuck jobs. The printer appears to be online. Let me check the network configuration.', datetime('now', '-4 days')),
                (${ticketIds[1] || 2}, ${customer1Id}, 'Thank you for checking. I will try printing again and let you know if the issue persists.', datetime('now', '-3 days')),
                (${ticketIds[2] || 3}, ${agent2Id}, 'Email signature template has been updated and deployed to all users. The new template includes the updated logo and contact information as requested.', datetime('now', '-7 days')),
                (${ticketIds[2] || 3}, ${customer1Id}, 'The new template looks great! Thank you for the quick update.', datetime('now', '-6 days')),
                (${ticketIds[4] || 5}, ${agentId}, 'I have reviewed your permissions and granted you access to the Marketing shared drive. Please try accessing it again and let me know if you encounter any issues.', datetime('now', '-2 days')),
                (${ticketIds[4] || 5}, ${customer1Id}, 'Access is working now, thank you!', datetime('now', '-1 day')),
                (${ticketIds[5] || 6}, ${agentId}, 'I have updated your display driver and adjusted the resolution settings. The monitor should now display at 1920x1080. Please restart your computer if the changes do not take effect immediately.', datetime('now', '-5 days')),
                (${ticketIds[5] || 6}, ${customer1Id}, 'Resolution is now correct after restart. Issue resolved, thank you!', datetime('now', '-4 days')),
                (${ticketIds[7] || 8}, ${agentId}, 'License renewal has been processed. New license keys have been sent to your department email. Please distribute them to your team members.', datetime('now', '-9 days')),
                (${ticketIds[7] || 8}, ${sarahId}, 'Received the licenses, thank you! All team members have been updated successfully.', datetime('now', '-8 days')),
                (${ticketIds[8] || 9}, ${agentId}, 'I have identified the issue - the database connection pool is being exhausted during peak hours. I am implementing connection pooling improvements and monitoring.', datetime('now', '-4 hours')),
                (${ticketIds[8] || 9}, ${sarahId}, 'Thank you for the update. The performance has improved slightly but still not at optimal levels. Please keep me informed of progress.', datetime('now', '-2 hours')),
                (${ticketIds[12] || 13}, ${agentId}, 'All three accounts have been unlocked and passwords reset. Users have been notified via email with temporary passwords that must be changed on first login.', datetime('now', '-11 days')),
                (${ticketIds[15] || 16}, ${agent2Id}, 'I have configured your iPhone with email, calendar, and VPN access. The device should now be fully functional. Please test and let me know if you need any adjustments.', datetime('now', '-1 day')),
                (${ticketIds[15] || 16}, ${emilyId}, 'Everything is working perfectly. Thank you for the quick setup!', datetime('now', '-12 hours')),
                (${ticketIds[17] || 18}, ${agentId}, 'I''ve investigated the coffee machine error 418. This is actually a reference to HTTP status code 418 "I''m a teapot" - an April Fools'' joke from 1998. The machine is functioning normally. The error message is just a quirky feature. You can safely ignore it and continue brewing coffee.', datetime('now', '-20 hours')),
                (${ticketIds[17] || 18}, ${dave404Id}, 'Oh! That makes sense. I tried brewing tea instead and it worked perfectly. Thanks for the explanation!', datetime('now', '-18 hours')),
                (${ticketIds[18] || 19}, ${agentId}, 'I''ve researched "Adobe Reader Pro Enterprise Edition 2025" and I cannot find any such product. Adobe Reader is free software, and there is no "Pro Enterprise Edition" version. Could you forward me the email you received? It might be a phishing attempt.', datetime('now', '-2 days')),
                (${ticketIds[18] || 19}, ${dave404Id}, 'You''re right, I checked and it was actually an ad for a PDF converter. My mistake! Thanks for looking into it.', datetime('now', '-1 day')),
                (${ticketIds[19] || 20}, ${agent2Id}, 'The beeping pattern you''re describing sounds like POST (Power-On Self-Test) beep codes. One beep is normal (system OK), but multiple beeps indicate hardware issues. However, your description suggests the beeps are happening after boot, which is unusual. Can you record the beep pattern and send it? Also, please don''t beep back at your computer - it won''t help.', datetime('now', '-1 day')),
                (${ticketIds[20] || 21}, ${agentId}, 'A mouse cursor moving on its own is usually caused by a faulty mouse, touchpad interference, or malware. Since you''ve unplugged the mouse and it still happens, please check if you have a wireless mouse nearby that might be interfering, or if your laptop touchpad is being activated accidentally. Also, run a malware scan. Your computer is likely not haunted, but let''s rule out the technical issues first.', datetime('now', '-3 hours')),
                (${ticketIds[21] || 22}, ${agentId}, 'I appreciate your enthusiasm, but 1.21 gigawatts is a unit of power (from Back to the Future), not internet speed. Internet speeds are measured in megabits or gigabits per second (Mbps/Gbps). I''ve upgraded your connection to 1 Gbps, which should be more than sufficient for your needs. If you need to time travel, you''ll need to contact a different department.', datetime('now', '-6 days')),
                (${ticketIds[21] || 22}, ${dave404Id}, 'The 1 Gbps is working great! I haven''t tried time travel yet, but the internet is definitely faster. Thanks!', datetime('now', '-5 days')),
                (${ticketIds[22] || 23}, ${agentId}, 'Your keyboard is not typing in reverse - you might have accidentally enabled "Right-to-Left" text direction or installed a language pack that reverses text. Check your keyboard language settings in Windows. Also, turning your keyboard upside down won''t help, but I appreciate the creative troubleshooting attempt!', datetime('now', '-4 hours'))`, function(err) {
                if (err) {
                  console.error('Error inserting comments:', err);
                  return insertFAQ(db, callback);
                }

                insertFAQ(db, callback);
              });
            });
          });
        });
      } else {
        // Tickets already exist, just insert FAQ if needed
        insertFAQ(db, callback);
      }
    });
}

// Helper function to insert FAQ
function insertFAQ(db, callback) {
  db.get("SELECT COUNT(*) as count FROM faq", (err, row) => {
    if (err) {
      console.error('Error checking FAQ:', err);
      return callback();
    }

    if (row.count === 0) {
      // Insert more comprehensive FAQ
      db.run(`INSERT INTO faq (question, answer, category) VALUES 
        ('How do I create a support ticket?', 'To create a new support ticket, click on the "Create New Ticket" button in your dashboard. Fill in the title, description, and select the priority level. You can also attach files if needed.', 'general'),
        ('What are the different ticket priorities?', 'Tickets can be set to Low, Medium, or High priority. High priority tickets are for urgent issues affecting business operations. Medium priority is for important but not critical issues. Low priority is for general requests.', 'general'),
        ('How do I reset my password?', 'Click on "Forgot password?" on the login page and enter your email address. You will receive a password reset link via email. If you do not receive the email, contact your system administrator.', 'account'),
        ('Can I edit a ticket after creating it?', 'Currently, you cannot edit the title or description of a ticket after it has been created. However, you can add comments to provide additional information or updates.', 'general'),
        ('How are tickets assigned to agents?', 'Tickets can be automatically assigned based on workload, or manually assigned by administrators. You can also request assignment to a specific agent in the ticket comments.', 'general'),
        ('What should I do if my ticket is not being addressed?', 'If your ticket has been open for an extended period without response, you can add a comment to bring it to attention, or contact your administrator to escalate the issue.', 'general'),
        ('How do I track the status of my tickets?', 'All your tickets are visible in your dashboard. You can see the current status (Open, In Progress, Resolved, Closed) and filter or search for specific tickets.', 'general'),
        ('Can I attach files to tickets?', 'Yes, you can attach files when creating a ticket. Supported file types include documents, images, and other common file formats. Maximum file size is 10MB.', 'general'),
        ('What happens when a ticket is closed?', 'When a ticket is marked as closed, it means the issue has been resolved. You can still view closed tickets in your dashboard, but you cannot add new comments to closed tickets.', 'general'),
        ('How do I contact support directly?', 'For urgent matters, you can contact the IT support team directly at support@company.com or call the helpdesk at extension 1234 during business hours.', 'contact'),
        ('What information should I include in a ticket?', 'Include a clear title, detailed description of the issue, steps to reproduce the problem (if applicable), error messages, and any relevant system information. The more details you provide, the faster we can resolve the issue.', 'general'),
        ('How long does it take to resolve tickets?', 'Response times vary based on priority. High priority tickets typically receive a response within 2 hours during business hours. Medium priority tickets within 24 hours, and low priority tickets within 3-5 business days.', 'general'),
        ('Why does my coffee machine show error 418?', 'Error 418 "I''m a teapot" is a reference to an April Fools'' RFC from 1998. If your coffee machine displays this, it''s likely just a quirky message and the machine should work fine. Try brewing anyway - it might just be having an identity crisis.', 'general'),
        ('Can I upgrade my internet to 1.21 gigawatts?', 'While 1.21 gigawatts sounds impressive (and would be great for time travel), internet speeds are measured in bits per second, not watts. We can upgrade you to gigabit speeds (1 Gbps), which should be more than enough for most needs. For actual time travel, please contact the physics department.', 'general'),
        ('My computer keeps beeping - should I beep back?', 'No, please don''t beep back at your computer. The beeping is likely POST (Power-On Self-Test) codes indicating hardware status. One beep usually means everything is OK. Multiple beeps indicate an issue. If you''re concerned, please open a ticket with details about the beep pattern.', 'general'),
        ('Is my computer haunted if the mouse moves by itself?', 'Probably not haunted, but it could be a faulty mouse, touchpad interference, or malware. Try unplugging external mice, check if your laptop touchpad is being activated accidentally, and run a malware scan. If the issue persists after these steps, then we can investigate further. Ghosts are usually the last thing to check.', 'general')`, function(err) {
        if (err) {
          console.error('Error inserting FAQ:', err);
          return callback();
        }

        console.log('Database initialized with realistic sample data');
        callback();
      });
    } else {
      console.log('Database initialized with realistic sample data');
      callback();
    }
  });
}

module.exports = initDatabase;

// If run directly, initialize database
if (require.main === module) {
  const db = new sqlite3.Database(DB_PATH);
  initDatabase(db, () => {
    console.log('Database initialization complete');
    db.close();
  });
}
