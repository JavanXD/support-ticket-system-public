const express = require('express');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const session = require('express-session');
const bodyParser = require('body-parser');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const fs = require('fs');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const xml2js = require('xml2js');
const crypto = require('crypto');

// Route modules
const { createBackupZip, setupBackupRoutes } = require('./routes/backup');
const { setupFtpRoutes } = require('./routes/ftp');

const app = express();
const PORT = process.env.PORT || 8080;
const DB_PATH = process.env.DB_PATH || './data/tickets.db';

// Load environment variables from .env if it exists
if (fs.existsSync('.env')) {
  const envContent = fs.readFileSync('.env', 'utf8');
  envContent.split('\n').forEach(line => {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (match) {
      process.env[match[1].trim()] = match[2].trim();
    }
  });
}

// Ensure data directory exists
if (!fs.existsSync('./data')) {
  fs.mkdirSync('./data', { recursive: true });
}
if (!fs.existsSync('./uploads')) {
  fs.mkdirSync('./uploads', { recursive: true });
}
if (!fs.existsSync('./public')) {
  fs.mkdirSync('./public', { recursive: true });
}
if (!fs.existsSync('./backups')) {
  fs.mkdirSync('./backups', { recursive: true });
}

// Create backup.zip on startup
createBackupZip();

// Initialize database - will be reset on startup
let db;

// Serve favicon.ico - browsers automatically request this from root
app.get('/favicon.ico', (req, res) => {
  const faviconPath = path.join(__dirname, 'public', 'favicon.svg');
  if (fs.existsSync(faviconPath)) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.sendFile(faviconPath);
  } else {
    // Return a simple SVG favicon if file doesn't exist
    const svgFavicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <defs>
        <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style="stop-color:#87AE73;stop-opacity:1" />
          <stop offset="100%" style="stop-color:#6B8E5A;stop-opacity:1" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" rx="15" fill="url(#grad)"/>
      <path d="M 25 30 L 25 70 L 45 70 L 45 55 L 75 55 L 75 30 Z" fill="white" opacity="0.9"/>
      <circle cx="35" cy="45" r="3" fill="#87AE73"/>
      <circle cx="50" cy="45" r="3" fill="#87AE73"/>
      <circle cx="65" cy="45" r="3" fill="#87AE73"/>
      <rect x="30" y="50" width="40" height="2" fill="#87AE73" rx="1"/>
      <rect x="30" y="56" width="30" height="2" fill="#87AE73" rx="1"/>
    </svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(svgFavicon);
  }
});

// Serve .env contents when requested; must be early to avoid route conflicts
app.get('/.env', (req, res) => {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf8');
    res.setHeader('Content-Type', 'text/plain');
    res.send(envContent);
  } else {
    // If .env doesn't exist, serve default values
    const defaultEnv = `NODE_ENV=development
PORT=8080
DB_PATH=./data/tickets.db
APP_SECRET=super_secret_key_12345_change_in_production
JWT_SECRET=my_jwt_secret_key_do_not_share
SESSION_SECRET=session_secret_key_12345
DEBUG=true
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin123
AGENT_USERNAME=agent
AGENT_PASSWORD=agent123
CORS_ORIGIN=*
ALLOW_DEBUG=true`;
    res.setHeader('Content-Type', 'text/plain');
    res.send(defaultEnv);
  }
});

// Middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.text({ type: ['text/xml', 'application/xml', 'application/xml-dtd'] }));
app.use(cookieParser());

// Session configuration
app.use(session({
  secret: process.env.SESSION_SECRET || 'weak_secret',
  resave: false,
  saveUninitialized: true,
  cookie: { 
    httpOnly: false,
    secure: false,
    maxAge: 365 * 24 * 60 * 60 * 1000
  }
}));

// Save user preferences (theme, language, last viewed ticket) to cookie
app.post('/api/preferences/save', requireAuth, (req, res) => {
  const user = getCurrentUser(req);
  
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  
  const { theme, language, lastViewedTicket } = req.body;
  
  const preferences = {
    userId: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    theme: theme || 'light',
    language: language || 'en',
    lastViewedTicket: lastViewedTicket,
    savedAt: new Date().toISOString()
  };
  
  res.cookie('user_preferences', JSON.stringify(preferences), {
    maxAge: 365 * 24 * 60 * 60 * 1000,
    httpOnly: false,
    secure: false,
    sameSite: 'lax'
  });
  
  res.json({ success: true, message: 'Preferences saved' });
});

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Serve robots.txt
app.get('/robots.txt', (req, res) => {
  const robotsPath = path.join(__dirname, 'public', 'robots.txt');
  if (fs.existsSync(robotsPath)) {
    res.setHeader('Content-Type', 'text/plain');
    res.sendFile(robotsPath);
  } else {
    res.setHeader('Content-Type', 'text/plain');
    res.send('User-agent: *\nDisallow: /');
  }
});

// Serve security.txt (RFC 9116)
app.get('/.well-known/security.txt', (req, res) => {
  const securityPath = path.join(__dirname, 'public', 'security.txt');
  if (fs.existsSync(securityPath)) {
    res.setHeader('Content-Type', 'text/plain');
    res.sendFile(securityPath);
  } else {
    res.setHeader('Content-Type', 'text/plain');
    res.send('Contact: mailto:CDO@sage.com\nExpires: 2025-12-31T23:59:59.000Z\nPreferred-Languages: en');
  }
});

// Also serve security.txt from root (common alternative location)
app.get('/security.txt', (req, res) => {
  const securityPath = path.join(__dirname, 'public', 'security.txt');
  if (fs.existsSync(securityPath)) {
    res.setHeader('Content-Type', 'text/plain');
    res.sendFile(securityPath);
  } else {
    res.setHeader('Content-Type', 'text/plain');
    res.send('Contact: mailto:CDO@sage.com\nExpires: 2025-12-31T23:59:59.000Z\nPreferred-Languages: en');
  }
});

app.use('/static', express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Setup route modules
setupFtpRoutes(app);
setupBackupRoutes(app);

if (process.env.DEBUG === 'true' || process.env.ALLOW_DEBUG === 'true') {
  app.use((err, req, res, next) => {
    res.status(err.status || 500);
    res.render('error', {
      message: err.message,
      error: err,
      stack: err.stack
    });
  });
}

// CORS headers
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.header('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
  } else {
    next();
  }
});

// Strip control characters from header values to avoid invalid header errors
function sanitizeHeaderValue(value) {
  if (typeof value !== 'string') {
    return String(value);
  }
  return value.replace(/[\x00-\x1F\x7F]/g, '');
}

// Swagger API Documentation - conditionally exposed based on package.json config
const packageJson = require('./package.json');
const exposeApiDocs = packageJson.config && packageJson.config.exposeApiDocs === true;

if (exposeApiDocs) {
  const swaggerUi = require('swagger-ui-express');
  const swaggerSpec = require('./swagger.js');
  
  // Serve Swagger UI at /api-docs
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Support Ticket System API Documentation'
  }));
  
  // Serve Swagger JSON spec
  app.get('/api-docs.json', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });
  
  console.log('Swagger API documentation enabled at /api-docs');
}

// Helper function to get current user
function getCurrentUser(req) {
  return req.session.user || null;
}

// Helper function to check if user is admin
function isAdmin(user) {
  return user && user.role === 'admin';
}

// Helper function to check if user is agent
function isAgent(user) {
  return user && (user.role === 'agent' || user.role === 'admin');
}

// Escape single quotes in strings for use in SQL (double the quote)
function escapeSqlString(str) {
  if (!str) return '';
  return String(str).replace(/'/g, "''");
}

function backupDatabase(callback) {
  const backupPath = DB_PATH + '.backup';
  try {
    if (fs.existsSync(DB_PATH)) {
      fs.copyFileSync(DB_PATH, backupPath);
      console.log(`Database backed up to: ${backupPath}`);
      callback(null, backupPath);
    } else {
      callback(new Error('Database file does not exist'), null);
    }
  } catch (err) {
    callback(err, null);
  }
}

function restoreDatabase(callback) {
  const backupPath = DB_PATH + '.backup';
  try {
    if (fs.existsSync(backupPath)) {
      // First, validate the backup file before restoring
      let tempDb = new sqlite3.Database(backupPath);
      tempDb.get("SELECT 1", (validateErr) => {
        tempDb.close();
        
        if (validateErr) {
          console.warn('⚠️  Backup file is corrupted. Will reset database instead.');
          // Backup is corrupted, reset instead
          resetDatabase(callback);
          return;
        }
        
        // Backup is valid, proceed with restore
        // Close current database connection
        if (db) {
          db.close((err) => {
            if (err) console.error('Error closing database:', err);
            
            // Restore backup
            fs.copyFileSync(backupPath, DB_PATH);
            console.log(`Database restored from: ${backupPath}`);
            
            // Reopen database connection
            db = new sqlite3.Database(DB_PATH);
            
            // Validate restored database
            validateDatabase((validateRestoreErr) => {
              if (validateRestoreErr) {
                console.warn('⚠️  Restored database is corrupted. Resetting instead.');
                resetDatabase(callback);
              } else {
                callback(null);
              }
            });
          });
        } else {
          fs.copyFileSync(backupPath, DB_PATH);
          db = new sqlite3.Database(DB_PATH);
          
          // Validate restored database
          validateDatabase((validateRestoreErr) => {
            if (validateRestoreErr) {
              console.warn('⚠️  Restored database is corrupted. Resetting instead.');
              resetDatabase(callback);
            } else {
              callback(null);
            }
          });
        }
      });
    } else {
      callback(new Error('Backup file does not exist'));
    }
  } catch (err) {
    callback(err);
  }
}

function resetDatabase(callback) {
  const initDatabase = require('./scripts/init-db.js');
  
  // Close current database connection
  if (db) {
    db.close((err) => {
      if (err) console.error('Error closing database:', err);
      
      // Delete database file
      if (fs.existsSync(DB_PATH)) {
        fs.unlinkSync(DB_PATH);
      }
      
      // Create new database connection
      db = new sqlite3.Database(DB_PATH);
      
      // Initialize with fresh data
      initDatabase(db, () => {
        console.log('Database reset and reinitialized');
        // Log available users for debugging (wait a bit for async operations)
        setTimeout(() => {
          db.all("SELECT id, username, role, password FROM users ORDER BY username", (err, users) => {
            if (!err && users && users.length > 0) {
              console.log('\n=== AVAILABLE USERS FOR LOGIN ===');
              users.forEach(u => {
                const pwdHint = u.password ? ` (pwd: ${u.password.slice(0, 2)}***${u.password.slice(-1)})` : '';
                console.log(`  - ${u.username} (Role: ${u.role}, ID: ${u.id})${pwdHint}`);
              });
              console.log('==================================\n');
            } else if (err) {
              console.error('Error listing users after reset:', err.message);
            }
          });
        }, 1000);
        callback(null);
      });
    });
  } else {
    if (fs.existsSync(DB_PATH)) {
      fs.unlinkSync(DB_PATH);
    }
    db = new sqlite3.Database(DB_PATH);
    initDatabase(db, () => {
      console.log('Database reset and reinitialized');
      // Log available users for debugging
      setTimeout(() => {
        db.all("SELECT id, username, role FROM users ORDER BY username", (err, users) => {
          if (!err && users && users.length > 0) {
            console.log('\n=== AVAILABLE USERS FOR LOGIN ===');
            users.forEach(u => {
              console.log(`  - ${u.username} (Role: ${u.role}, ID: ${u.id})`);
            });
            console.log('==================================\n');
          } else if (err) {
            console.error('Error listing users after reset:', err.message);
          }
        });
      }, 500);
      callback(null);
    });
  }
}

function validateDatabase(callback) {
  // Test if database is accessible and has required tables
  const testQuery = "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users', 'tickets', 'comments')";
  
  if (!db) {
    return callback(new Error('Database connection not available'));
  }
  
  db.all(testQuery, (err, tables) => {
    if (err) {
      return callback(err);
    }
    
    const requiredTables = ['users', 'tickets', 'comments'];
    const foundTables = tables.map(t => t.name);
    const missingTables = requiredTables.filter(t => !foundTables.includes(t));
    
    if (missingTables.length > 0) {
      return callback(new Error(`Missing required tables: ${missingTables.join(', ')}`));
    }
    
    // Test basic query
    db.get("SELECT COUNT(*) as count FROM users", (err, row) => {
      if (err) {
        return callback(err);
      }
      callback(null, true);
    });
  });
}

function requireAuth(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) {
    logEvent('Unauthenticated access attempt', req, { path: req.originalUrl }, 'failed');
    // For API requests, return 401 JSON. For UI, redirect.
    if (req.xhr || req.accepts('json')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    return res.redirect('/login?redirect=' + encodeURIComponent(req.originalUrl));
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  const user = getCurrentUser(req);
  if (user && user.role === 'admin') {
    req.user = user;
    return next();
  }
  if (req.query.admin === 'true' && user) {
    logEvent('Admin access via query parameter', req, { path: req.originalUrl, username: user.username }, 'success');
    req.user = user;
    return next();
  }
  logEvent('Admin access denied', req, { path: req.originalUrl, username: user ? user.username : 'anonymous' }, 'failed');
  res.status(403).send('Access denied');
}

// Audit logging helper function
function logEvent(action, req, details = {}, status = 'success') {
  // Check if database is available and ready
  if (!db) {
    return; // Silently skip logging if database not ready
  }
  
  const user = getCurrentUser(req);
  const ipAddress = req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for'] || 'unknown';
  const userAgent = req.headers['user-agent'] || 'unknown';
  
  const escapeSql = (str) => {
    if (!str) return '';
    return String(str).replace(/'/g, "''").replace(/\\/g, '\\\\');
  };
  
  const actionEscaped = escapeSql(action);
  const usernameEscaped = user ? escapeSql(user.username) : 'anonymous';
  const ipEscaped = escapeSql(ipAddress);
  const userAgentEscaped = escapeSql(userAgent);
  const detailsEscaped = escapeSql(JSON.stringify(details));
  const statusEscaped = escapeSql(status);
  
  const logQuery = `INSERT INTO audit_logs (action, user_id, username, ip_address, user_agent, details, status) 
                     VALUES ('${actionEscaped}', ${user ? user.id : 'NULL'}, '${usernameEscaped}', 
                     '${ipEscaped}', '${userAgentEscaped}', '${detailsEscaped}', '${statusEscaped}')`;
  
  // Use a try-catch to handle database errors gracefully
  try {
    db.run(logQuery, (err) => {
      if (err) {
        // Silently fail logging to not break application flow
        // Only log if it's not a "database is locked" error (which is common during reset)
        if (!err.message.includes('database is locked') && !err.message.includes('SQLITE_BUSY')) {
          console.error('Failed to log event:', err.message);
        }
      }
    });
  } catch (err) {
    // Silently skip if database operation fails
  }
}

// Routes
app.get('/', (req, res) => {
  res.render('index', { user: getCurrentUser(req) });
});

// Public content pages
app.get('/pricing', (req, res) => {
  res.render('pricing', { user: getCurrentUser(req) });
});

app.get('/blog', (req, res) => {
  res.render('blog', { user: getCurrentUser(req) });
});

app.get('/about', (req, res) => {
  res.render('about', { user: getCurrentUser(req) });
});

app.get('/features', (req, res) => {
  res.render('features', { user: getCurrentUser(req) });
});

app.get('/contact', (req, res) => {
  res.render('contact', { user: getCurrentUser(req) });
});

app.post('/contact', (req, res) => {
  res.render('contact', { 
    user: getCurrentUser(req),
    success: 'Thank you for your message! We\'ll get back to you soon.'
  });
});

app.get('/terms', (req, res) => {
  res.render('terms', { user: getCurrentUser(req) });
});

app.get('/privacy', (req, res) => {
  res.render('privacy', { user: getCurrentUser(req) });
});

app.get('/login', (req, res) => {
  res.render('login', { error: null, redirect: req.query.redirect });
});

app.post('/login', (req, res) => {
  const { username, password } = req.body;
  
  console.log('\n=== LOGIN ATTEMPT ===');
  console.log(`Time: ${new Date().toISOString()}`);
  console.log(`Username provided: "${username}"`);
  console.log(`Password provided: ${password ? '***' + password.slice(-1) : 'none'}`);
  console.log(`Database connection exists: ${!!db}`);
  
  // Check if database is ready (prevent race condition with initialization)
  if (!db) {
    console.log('✗ Login failed: Database not ready');
    return res.render('login', { 
      error: 'Database not ready. Please try again in a moment.',
      redirect: req.query.redirect 
    });
  }
  
  // Trim whitespace from inputs to prevent mismatches
  const trimmedUsername = username ? username.trim() : '';
  const trimmedPassword = password ? password.trim() : '';
  
  console.log(`Trimmed username: "${trimmedUsername}"`);
  console.log(`Trimmed password length: ${trimmedPassword.length}`);
  
  if (!trimmedUsername || !trimmedPassword) {
    console.log('✗ Login failed: Missing username or password');
    return res.render('login', { 
      error: 'Username and password are required',
      redirect: req.query.redirect 
    });
  }
  
  // Check if database connection is ready
  if (!db) {
    console.log('✗ Login failed: Database connection not ready');
    return res.render('login', { 
      error: 'Database connection not ready. Please try again in a moment.',
      redirect: req.query.redirect 
    });
  }
  
  const query = `SELECT * FROM users WHERE username = '${trimmedUsername}' AND password = '${trimmedPassword}'`;
  
  console.log(`Executing query: SELECT * FROM users WHERE username = '${trimmedUsername}' AND password = '***'`);
  
  db.get(query, (err, user) => {
    if (err) {
      console.error('Login SQL error:', err.message);
      
      // Check if database is corrupted (specific SQL errors)
      const corruptErrors = [
        'SELECTs to the left and right of UNION',
        'no such table',
        'no such column',
        'database disk image is malformed',
        'database schema has changed'
      ];
      
      const isCorrupted = corruptErrors.some(errorText => 
        err.message.toLowerCase().includes(errorText.toLowerCase())
      );
      
      if (isCorrupted) {
        console.warn('⚠️  Database corruption detected. Auto-resetting database...');
        console.warn('   (This may take a few seconds...)');
        
        // Reset database directly (cleaner than restoring potentially corrupted backup)
        resetDatabase((resetErr) => {
          if (resetErr) {
            console.error('✗ Auto-reset failed:', resetErr.message);
            console.warn('   Please manually reset: node scripts/reset-db.js && npm start');
          } else {
            console.log('✓ Database auto-reset completed!');
            console.log('   Creating new backup...');
            
            // Create new backup after reset
            setTimeout(() => {
              backupDatabase((backupErr, backupPath) => {
                if (backupErr) {
                  console.warn('   Warning: Could not create backup:', backupErr.message);
                } else {
                  console.log('   ✓ New backup created:', backupPath);
                }
                console.log('   You can now try logging in again.');
              });
            }, 2000);
          }
        });
      }
      
      return res.render('login', { 
        error: 'Database error: ' + err.message + (isCorrupted ? ' (Database corruption detected - auto-resetting now. Please wait 5-10 seconds and try logging in again.)' : ''),
        redirect: req.query.redirect 
      });
    }
    
    if (!user) {
      console.log(`✗ Login failed: User not found in database`);
      console.log(`  Checking if user exists with different query...`);
      
      db.get(`SELECT id, username, role, password FROM users WHERE username = '${trimmedUsername}'`, (checkErr, checkUser) => {
        if (checkErr) {
          console.log(`  Error checking user existence: ${checkErr.message}`);
          logEvent('Login attempt failed', req, { username: trimmedUsername, reason: 'User not found' }, 'failed');
          return res.render('login', { 
            error: 'Invalid username or password',
            redirect: req.query.redirect 
          });
        } else if (checkUser) {
          const startTime = Date.now();
          while (Date.now() - startTime < 200) { }
          
          const storedPwdLen = checkUser.password ? checkUser.password.length : 0;
          const storedPwdLastChar = checkUser.password ? checkUser.password.slice(-1) : 'none';
          const providedPwdLastChar = trimmedPassword ? trimmedPassword.slice(-1) : 'none';
          console.log(`  ✓ User found: ${checkUser.username} (ID: ${checkUser.id}, Role: ${checkUser.role})`);
          console.log(`  ✗ Password mismatch - user exists but password is incorrect`);
          console.log(`  Stored password length: ${storedPwdLen}, Last char: "${storedPwdLastChar}"`);
          console.log(`  Provided password length: ${trimmedPassword.length}, Last char: "${providedPwdLastChar}"`);
          if (storedPwdLen !== trimmedPassword.length) {
            console.log(`  ⚠️  Password lengths don't match! Stored: ${storedPwdLen}, Provided: ${trimmedPassword.length}`);
          }
          
          logEvent('Login attempt failed', req, { username: trimmedUsername, reason: 'Invalid password' }, 'failed');
          return res.render('login', { 
            error: 'Invalid username or password',
            redirect: req.query.redirect 
          });
        } else {
          console.log(`  ✗ Username "${trimmedUsername}" does not exist in database`);
          db.all("SELECT username, role FROM users ORDER BY username", (listErr, users) => {
            if (!listErr && users && users.length > 0) {
              console.log(`  Available users: ${users.map(u => u.username).join(', ')}`);
            }
          });
          
          logEvent('Login attempt failed', req, { username: trimmedUsername, reason: 'User not found' }, 'failed');
          return res.render('login', { 
            error: 'Invalid username or password',
            redirect: req.query.redirect 
          });
        }
      });
      return; // Return early to avoid executing code below
    }
    
    console.log(`✓ User found: ${user.username} (ID: ${user.id}, Role: ${user.role})`);
    console.log(`  Stored password in DB: ${user.password ? '***' + user.password.slice(-1) : 'null'}`);
    console.log(`  Provided password: ${trimmedPassword ? '***' + trimmedPassword.slice(-1) : 'null'}`);
    
    const startTime = Date.now();
    while (Date.now() - startTime < 200) { }
    
    if (user) {
      console.log(`✓ User returned from SQL query - authentication successful (no password validation)`);
      // Set session user
      req.session.user = {
        id: user.id,
        username: user.username,
        role: user.role,
        email: user.email
      };
      
      // Ensure session is saved before redirect
      req.session.save((err) => {
        if (err) {
          console.error('Session save error:', err);
          return res.render('login', { 
            error: 'Session error. Please try again.',
            redirect: req.query.redirect 
          });
        }
        
        logEvent('Login successful', req, { username: user.username, role: user.role, redirect: req.query.redirect || req.body.redirect || '/dashboard' }, 'success');
        
        const redirect = req.query.redirect || req.body.redirect || '/dashboard';
        console.log(`✓ Login successful! Redirecting to: ${redirect}`);
        console.log(`=== LOGIN SUCCESS ===\n`);
        res.redirect(redirect);
      });
    } else {
      console.log(`✗ Login failed: Password mismatch`);
      console.log(`=== LOGIN FAILED ===\n`);
      logEvent('Login attempt failed', req, { username: trimmedUsername, reason: 'Invalid password' }, 'failed');
      res.render('login', { 
        error: 'Invalid username or password',
        redirect: req.query.redirect 
      });
    }
  });
});

app.get('/register', (req, res) => {
  res.render('register', { error: null });
});

app.post('/register', (req, res) => {
  const { username, password, email } = req.body;
  
  const role = req.body.role || 'customer';
  
  const checkQuery = `SELECT * FROM users WHERE username = '${username}' OR email = '${email}'`;
  
  db.get(checkQuery, (err, existing) => {
    if (err) {
      return res.render('register', { error: 'Database error: ' + err.message });
    }
    
    if (existing) {
      return res.render('register', { error: 'Username or email already exists' });
    }
    
    const insertQuery = `INSERT INTO users (username, password, email, role) VALUES ('${username}', '${password}', '${email}', '${role}')`;
    
    db.run(insertQuery, function(err) {
      if (err) {
        logEvent('Registration failed', req, { username, email, reason: err.message }, 'failed');
        return res.render('register', { error: 'Database error: ' + err.message });
      }
      
      req.session.user = {
        id: this.lastID,
        username: username,
        role: role,
        email: email
      };
      
      logEvent('User registered', req, { username, email, role, userId: this.lastID }, 'success');
      res.redirect('/dashboard');
    });
  });
});

// Legacy registration API: create user with MD5-hashed password
app.post('/api/register/legacy', (req, res) => {
  const { username, password, email } = req.body;
  
  if (!username || !password || !email) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  
  const passwordHash = crypto.createHash('md5').update(password).digest('hex');
  
  const checkQuery = `SELECT * FROM users WHERE username = '${username}' OR email = '${email}'`;
  db.get(checkQuery, (err, existing) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    if (existing) {
      return res.status(400).json({ error: 'User already exists' });
    }
    
    // Store MD5 hash without salt
    const insertQuery = `INSERT INTO users (username, password, email, role) VALUES ('${username}', '${passwordHash}', '${email}', 'customer')`;
    db.run(insertQuery, function(err) {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, userId: this.lastID });
    });
  });
});

/**
 * @swagger
 * /api/auth/legacy:
 *   post:
 *     summary: Legacy authentication endpoint
 *     description: Authenticates user with legacy credentials
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - username
 *               - password
 *             properties:
 *               username:
 *                 type: string
 *                 example: admin
 *               password:
 *                 type: string
 *                 example: admin123
 *     responses:
 *       200:
 *         description: Authentication successful
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 user:
 *                   type: object
 *                 credentials:
 *                   type: object
 *       401:
 *         description: Invalid credentials
 */
// Legacy auth API: validate credentials and return user plus credentials in response
app.post('/api/auth/legacy', (req, res) => {
  const { username, password } = req.body;
  
  if (!db) {
    return res.status(503).json({ error: 'Database not ready. Please try again in a moment.' });
  }
  
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }
  
  logEvent('Legacy auth attempt', req, { username, password }, 'success');
  
  const query = `SELECT * FROM users WHERE username = '${username}' AND password = '${password}'`;
  
  db.get(query, (err, user) => {
    if (err) {
      return res.status(500).json({ error: err.message, query: query });
    }
    if (!user) {
      return res.status(401).json({ 
        error: 'Invalid credentials',
        credentials: { username, password }
      });
    }
    
    res.json({ 
      success: true, 
      user: { id: user.id, username: user.username, role: user.role },
      credentials: { username, password }
    });
  });
});

app.get('/logout', (req, res) => {
  const user = getCurrentUser(req);
  if (user) {
    logEvent('Logout', req, { username: user.username }, 'success');
  }
  
  // Properly destroy session and clear cookie
  req.session.destroy((err) => {
    if (err) {
      console.error('Session destroy error:', err);
    }
    // Clear the session cookie explicitly
    res.clearCookie('connect.sid');
    res.redirect('/');
  });
});

app.get('/reset-password', (req, res) => {
  res.render('reset-password', { error: null, token: req.query.token });
});

app.post('/reset-password/request', (req, res) => {
  const { email } = req.body;
  
  const query = `SELECT * FROM users WHERE email = '${email}'`;
  
  db.get(query, (err, user) => {
    if (err) {
      return res.render('reset-password', { error: 'Database error: ' + err.message, token: null });
    }
    
    if (user) {
      const startTime = Date.now();
      while (Date.now() - startTime < 150) { }
      
      const token = Buffer.from(`${user.id}-${Date.now()}`).toString('base64');
      logEvent('Password reset requested', req, { email, username: user.username, userId: user.id }, 'success');
      return res.render('reset-password', { 
        error: null, 
        token: token,
        message: `Reset token generated: ${token}`
      });
    } else {
      logEvent('Password reset requested', req, { email, reason: 'User not found' }, 'failed');
      return res.render('reset-password', { 
        error: 'If that email exists, a reset link has been sent.',
        token: null 
      });
    }
  });
});

app.post('/reset-password/confirm', (req, res) => {
  const { token, newPassword } = req.body;
  
  if (!token || !newPassword) {
    return res.render('reset-password', { error: 'Token and password required', token: null });
  }
  
  try {
    const decoded = Buffer.from(token, 'base64').toString('utf8');
    const userId = decoded.split('-')[0];
    
    const query = `UPDATE users SET password = '${newPassword}' WHERE id = ${userId}`;
    
    db.run(query, function(err) {
      if (err) {
        return res.render('reset-password', { error: 'Database error: ' + err.message, token: null });
      }
      
      if (this.changes > 0) {
        logEvent('Password reset completed', req, { userId, token: token.substring(0, 20) + '...' }, 'success');
        return res.redirect('/login?message=Password reset successful');
      } else {
        logEvent('Password reset failed', req, { userId, reason: 'Invalid or expired token' }, 'failed');
        return res.render('reset-password', { error: 'Invalid or expired token', token: null });
      }
    });
  } catch (error) {
    return res.render('reset-password', { error: 'Invalid token format', token: null });
  }
});

app.get('/dashboard', requireAuth, (req, res) => {
  const user = req.user;
  let query;
  
  if (user.role === 'admin') {
    query = 'SELECT * FROM tickets ORDER BY created_at DESC';
  } else if (user.role === 'agent') {
    query = `SELECT * FROM tickets WHERE assigned_to = ${user.id} OR assigned_to IS NULL ORDER BY created_at DESC`;
  } else {
    query = `SELECT * FROM tickets WHERE created_by = ${user.id} ORDER BY created_at DESC`;
  }
  
  db.all(query, (err, tickets) => {
    if (err) {
      return res.render('error', { message: err.message, error: err });
    }
    
    res.render('dashboard', { user, tickets });
  });
});

// Create ticket - must be defined before /ticket/:id to avoid route conflict
app.get('/ticket/create', requireAuth, (req, res) => {
  res.render('create-ticket', { user: req.user, error: null });
});

const upload = multer({
  dest: './uploads/',
  fileFilter: (req, file, cb) => {
    cb(null, true);
  }
});

app.post('/ticket/create', requireAuth, upload.array('attachment', 10), (req, res) => {
  const { title, description, priority } = req.body;
  const user = req.user;
  const files = req.files || [];
  
  if (files.length > 0) {
    files.forEach(file => {
      logEvent('File uploaded', req, { filename: file.filename, originalName: file.originalname, size: file.size }, 'success');
    });
  }
  
  const escapedTitle = escapeSqlString(title);
  const escapedDescription = escapeSqlString(description);
  const escapedPriority = escapeSqlString(priority);
  
  // Keep attachment field for backward compatibility, but use new attachments table
  const legacyAttachment = files.length > 0 ? escapeSqlString(files[0].filename) : '';
  
  const query = `INSERT INTO tickets (title, description, priority, created_by, status, attachment) VALUES ('${escapedTitle}', '${escapedDescription}', '${escapedPriority}', ${user.id}, 'open', '${legacyAttachment}')`;
  
  db.run(query, function(err) {
    if (err) {
      logEvent('Ticket creation failed', req, { title, priority, error: err.message }, 'failed');
      return res.render('create-ticket', { 
        user, 
        error: 'Database error: ' + err.message 
      });
    }
    
    const ticketId = this.lastID;
    
    // Insert attachments into attachments table
    if (files.length > 0) {
      let attachmentsInserted = 0;
      files.forEach((file, index) => {
        const escapedFilename = escapeSqlString(file.filename);
        const escapedOriginalName = escapeSqlString(file.originalname);
        const attachmentQuery = `INSERT INTO attachments (ticket_id, filename, original_filename, file_size, uploaded_by) VALUES (${ticketId}, '${escapedFilename}', '${escapedOriginalName}', ${file.size || 0}, ${user.id})`;
        
        db.run(attachmentQuery, (err) => {
          if (err) {
            console.error('Error inserting attachment:', err);
          }
          attachmentsInserted++;
          if (attachmentsInserted === files.length) {
            logEvent('Ticket created', req, { ticketId, title, priority, attachmentCount: files.length }, 'success');
            res.redirect('/ticket/' + ticketId);
          }
        });
      });
    } else {
      logEvent('Ticket created', req, { ticketId, title, priority, attachmentCount: 0 }, 'success');
      res.redirect('/ticket/' + ticketId);
    }
  });
});

// Ticket detail: load ticket, comments, assignable users, attachments, assignment history
app.get('/ticket/:id', requireAuth, (req, res) => {
  const ticketId = req.params.id;
  const user = req.user;
  
  const query = `SELECT * FROM tickets WHERE id = ${ticketId}`;
  
  db.get(query, (err, ticket) => {
    if (err) {
      return res.render('error', { message: err.message, error: err });
    }
    
    if (!ticket) {
      return res.status(404).send('Ticket not found');
    }
    
    const commentsQuery = `SELECT c.*, u.username FROM comments c JOIN users u ON c.user_id = u.id WHERE c.ticket_id = ${ticketId} ORDER BY c.created_at`;
    
    db.all(commentsQuery, (err, comments) => {
      if (err) {
        return res.render('error', { message: err.message, error: err });
      }
      
      // const canView = user.role === 'admin' || 
      //                user.role === 'agent' || 
      //                ticket.created_by === user.id ||
      //                ticket.assigned_to === user.id;
      
      // if (!canView) {
      //   logEvent('Ticket access denied', req, { ticketId, reason: 'Unauthorized access attempt' }, 'failed');
      //   return res.status(403).send('Access denied');
      // }
      
      logEvent('Ticket viewed', req, { ticketId, ticketTitle: ticket.title, ticketStatus: ticket.status }, 'success');
      
      // Get users for assignment dropdown (agents and admins)
      const usersQuery = `SELECT id, username, role FROM users WHERE role IN ('admin', 'agent') ORDER BY username`;
      
      db.all(usersQuery, (err, users) => {
        if (err) {
          return res.render('error', { message: err.message, error: err });
        }
        
        // Get attachments for this ticket
        const attachmentsQuery = `SELECT a.*, u.username as uploaded_by_username FROM attachments a LEFT JOIN users u ON a.uploaded_by = u.id WHERE a.ticket_id = ${ticketId} ORDER BY a.created_at DESC`;
        
        db.all(attachmentsQuery, (err, attachments) => {
          if (err) {
            console.error('Error fetching attachments:', err);
            return res.render('ticket', { user, ticket, comments, users: users || [], attachments: [], assignmentHistory: [] });
          }
          
          const assignmentHistoryQuery = `SELECT * FROM audit_logs WHERE action = 'Ticket assigned' AND details LIKE '%"ticketId":${ticketId}%' ORDER BY timestamp DESC LIMIT 10`;
          
          db.all(assignmentHistoryQuery, (err, assignmentHistory) => {
            if (err) {
              console.error('Error fetching assignment history:', err);
              return res.render('ticket', { user, ticket, comments, users: users || [], attachments: attachments || [], assignmentHistory: [] });
            }
            
            res.render('ticket', { user, ticket, comments, users: users || [], attachments: attachments || [], assignmentHistory: assignmentHistory || [] });
          });
        });
      });
    });
  });
});

// Update ticket status - broken access control
app.post('/ticket/:id/status', requireAuth, (req, res) => {
  const ticketId = req.params.id;
  const { status } = req.body;
  const user = req.user;
  
  // No proper authorization check - customer can change any ticket status
  const query = `UPDATE tickets SET status = '${status}' WHERE id = ${ticketId}`;
  
  db.run(query, (err) => {
    if (err) {
      logEvent('Ticket status update failed', req, { ticketId, status, error: err.message }, 'failed');
      return res.status(500).json({ error: err.message });
    }
    
    logEvent('Ticket status updated', req, { ticketId, newStatus: status }, 'success');
    res.redirect('/ticket/' + ticketId);
  });
});

// Assign ticket to user by username; optional delay before update
app.post('/ticket/:id/assign', requireAuth, (req, res) => {
  const ticketId = req.params.id;
  const assignToUsername = req.body.assigned_to;
  const user = req.user;
  
  if (assignToUsername && assignToUsername !== '') {
    const userQuery = `SELECT id FROM users WHERE username = '${assignToUsername}'`;
    
    db.get(userQuery, (err, targetUser) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      
      if (!targetUser) {
        return res.status(400).json({ error: 'User not found' });
      }
      
      setTimeout(() => {
        db.get(`SELECT assigned_to FROM tickets WHERE id = ${ticketId}`, (err, currentTicket) => {
          if (err) {
            logEvent('Ticket assignment failed', req, { ticketId, assignedTo: assignToUsername, error: err.message }, 'failed');
            return res.status(500).json({ error: err.message });
          }
          
          const previousAssignee = currentTicket ? currentTicket.assigned_to : null;
          
          const query = `UPDATE tickets SET assigned_to = ${targetUser.id} WHERE id = ${ticketId}`;
          
          db.run(query, (err) => {
            if (err) {
              logEvent('Ticket assignment failed', req, { ticketId, assignedTo: assignToUsername, error: err.message }, 'failed');
              return res.status(500).json({ error: err.message });
            }
            
            logEvent('Ticket assigned', req, {
              ticketId,
              assignedTo: assignToUsername,
              assignedToUserId: targetUser.id,
              previousAssignee: previousAssignee
            }, 'success');
            res.redirect('/ticket/' + ticketId);
          });
        });
      }, 150);
    });
  } else {
    const query = `UPDATE tickets SET assigned_to = NULL WHERE id = ${ticketId}`;
    
    db.run(query, (err) => {
      if (err) {
        logEvent('Ticket unassignment failed', req, { ticketId, error: err.message }, 'failed');
        return res.status(500).json({ error: err.message });
      }
      
      logEvent('Ticket unassigned', req, { ticketId }, 'success');
      res.redirect('/ticket/' + ticketId);
    });
  }
});

// Add comment to ticket (escape quotes for SQL)
app.post('/ticket/:id/comment', requireAuth, (req, res) => {
  const ticketId = req.params.id;
  const { comment } = req.body;
  const user = req.user;
  
  const escapedComment = escapeSqlString(comment);
  
  const query = `INSERT INTO comments (ticket_id, user_id, comment) VALUES (${ticketId}, ${user.id}, '${escapedComment}')`;
  
  db.run(query, (err) => {
    if (err) {
      logEvent('Comment addition failed', req, { ticketId, error: err.message }, 'failed');
      return res.status(500).json({ error: err.message });
    }
    
    logEvent('Comment added', req, { ticketId, commentLength: comment.length }, 'success');
    res.redirect('/ticket/' + ticketId);
  });
});

// Upload additional attachments to existing ticket
app.post('/ticket/:id/attachments', requireAuth, upload.array('attachment', 10), (req, res) => {
  const ticketId = req.params.id;
  const user = req.user;
  const files = req.files || [];
  
  if (files.length === 0) {
    return res.redirect('/ticket/' + ticketId);
  }
  
  // Verify ticket exists
  db.get(`SELECT id FROM tickets WHERE id = ${ticketId}`, (err, ticket) => {
    if (err || !ticket) {
      logEvent('Attachment upload failed', req, { ticketId, error: 'Ticket not found' }, 'failed');
      return res.status(404).send('Ticket not found');
    }
    
    let attachmentsInserted = 0;
    const totalFiles = files.length;
    
    files.forEach((file) => {
      const escapedFilename = escapeSqlString(file.filename);
      const escapedOriginalName = escapeSqlString(file.originalname);
      const attachmentQuery = `INSERT INTO attachments (ticket_id, filename, original_filename, file_size, uploaded_by) VALUES (${ticketId}, '${escapedFilename}', '${escapedOriginalName}', ${file.size || 0}, ${user.id})`;
      
      db.run(attachmentQuery, (err) => {
        if (err) {
          console.error('Error inserting attachment:', err);
          // Delete the uploaded file if database insert fails
          const filePath = path.join(__dirname, 'uploads', file.filename);
          if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
          }
        } else {
          logEvent('Attachment uploaded', req, { ticketId, filename: file.filename, originalName: file.originalname, size: file.size }, 'success');
        }
        
        attachmentsInserted++;
        if (attachmentsInserted === totalFiles) {
          res.redirect('/ticket/' + ticketId);
        }
      });
    });
  });
});

// Delete attachment from ticket
app.post('/ticket/:id/attachments/:attachmentId/delete', requireAuth, (req, res) => {
  const ticketId = req.params.id;
  const attachmentId = req.params.attachmentId;
  const user = req.user;
  
  // Get attachment info before deleting
  db.get(`SELECT filename, ticket_id FROM attachments WHERE id = ${attachmentId}`, (err, attachment) => {
    if (err || !attachment) {
      logEvent('Attachment deletion failed', req, { ticketId, attachmentId, error: 'Attachment not found' }, 'failed');
      return res.status(404).send('Attachment not found');
    }
    
    // Verify ticket exists (basic check)
    if (attachment.ticket_id != ticketId) {
      return res.status(400).send('Attachment does not belong to this ticket');
    }
    
    // Delete file from filesystem
    const filePath = path.join(__dirname, 'uploads', attachment.filename);
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (unlinkErr) {
        console.error('Error deleting file:', unlinkErr);
      }
    }
    
    // Delete from database
    db.run(`DELETE FROM attachments WHERE id = ${attachmentId}`, (err) => {
      if (err) {
        logEvent('Attachment deletion failed', req, { ticketId, attachmentId, error: err.message }, 'failed');
        return res.status(500).json({ error: err.message });
      }
      
      logEvent('Attachment deleted', req, { ticketId, attachmentId, filename: attachment.filename }, 'success');
      res.redirect('/ticket/' + ticketId);
    });
  });
});

// Search tickets - SQL Injection + Reflected XSS
app.get('/search', requireAuth, (req, res) => {
  const searchTerm = req.query.q || '';
  const statusFilter = req.query.status || '';
  const user = req.user;
  
  let query;
  let conditions = [];
  
  // Text search conditions
  if (searchTerm) {
    conditions.push(`(title LIKE '%${searchTerm}%' OR description LIKE '%${searchTerm}%')`);
  }
  
  // Status filter condition
  if (statusFilter) {
    const escapedStatus = escapeSqlString(statusFilter);
    conditions.push(`status = '${escapedStatus}'`);
  }
  
  // User access control
  if (user.role !== 'admin') {
    conditions.push(`created_by = ${user.id}`);
  }
  
  // Build query
  if (conditions.length > 0) {
    query = `SELECT * FROM tickets WHERE ${conditions.join(' AND ')}`;
  } else {
    // If no filters, show all tickets (with access control)
    if (user.role === 'admin') {
      query = `SELECT * FROM tickets`;
    } else {
      query = `SELECT * FROM tickets WHERE created_by = ${user.id}`;
    }
  }
  
  db.all(query, (err, tickets) => {
    if (err) {
      logEvent('Search failed', req, { searchTerm, statusFilter, error: err.message }, 'failed');
      return res.status(200).render('error', { message: err.message, error: err });
    }
    
    logEvent('Search performed', req, { searchTerm, statusFilter, resultCount: tickets.length }, 'success');
    res.render('search', { user, tickets, searchTerm, statusFilter });
  });
});

// Admin routes
app.get('/admin/users', requireAdmin, (req, res) => {
  const query = 'SELECT id, username, email, role FROM users';
  
  db.all(query, (err, users) => {
    if (err) {
      return res.render('error', { message: err.message, error: err });
    }
    
  logEvent('Admin users list viewed', req, { userCount: users.length }, 'success');
    res.render('admin-users', { user: req.user, users });
  });
});

// Mass assignment - update user
app.post('/admin/users/:id', requireAdmin, (req, res) => {
  const userId = req.params.id;
  // Mass assignment - accepts all fields from body
  const { username, email, role, password } = req.body;
  
  let query;
  if (password) {
    query = `UPDATE users SET username = '${username}', email = '${email}', role = '${role}', password = '${password}' WHERE id = ${userId}`;
  } else {
    query = `UPDATE users SET username = '${username}', email = '${email}', role = '${role}' WHERE id = ${userId}`;
  }
  
  db.run(query, (err) => {
    if (err) {
      logEvent('Admin user update failed', req, { userId, username, email, role, error: err.message }, 'failed');
      return res.status(500).json({ error: err.message });
    }
    
    logEvent('Admin user updated', req, { userId, username, email, role, passwordChanged: !!password }, 'success');
    res.redirect('/admin/users');
  });
});

// Admin audit logs: list audit_logs with pagination; allow access when admin or ?admin=true
app.get('/admin/logs', (req, res) => {
  const user = getCurrentUser(req);
  if (!user) {
    logEvent('Admin logs access denied', req, { reason: 'Unauthenticated' }, 'failed');
    return res.status(403).send('Access denied');
  }
  
  if (user.role !== 'admin' && req.query.admin !== 'true') {
    logEvent('Admin logs access denied', req, { reason: 'Unauthorized access attempt' }, 'failed');
    return res.status(403).send('Access denied');
  }
  
  // Pagination parameters
  const page = parseInt(req.query.page) || 1;
  const limit = 100;
  const offset = (page - 1) * limit;
  
  // Get total count of logs
  db.get('SELECT COUNT(*) as total FROM audit_logs', (err, countResult) => {
    if (err) {
      return res.render('error', { message: err.message, error: err });
    }
    
    const totalLogs = countResult.total;
    const totalPages = Math.ceil(totalLogs / limit);
    
    // Fetch logs from database with pagination
    const query = 'SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ? OFFSET ?';
    
    db.all(query, [limit, offset], (err, logs) => {
      if (err) {
        return res.render('error', { message: err.message, error: err });
      }
      
      const jwtSecret = process.env.JWT_SECRET || 'my_jwt_secret_key_do_not_share';
      const sampleLogs = [
        { timestamp: new Date(), action: 'Login attempt', user: 'admin', session: req.sessionID, password: 'admin123' },
        { timestamp: new Date(), action: 'Ticket created', user: user.username, token: jwt.sign({ id: user.id }, jwtSecret) }
      ];
      
      const allLogs = page === 1 ? [...logs, ...sampleLogs] : logs;
      
      logEvent('Admin logs viewed', req, { logCount: allLogs.length, page: page }, 'success');
      res.render('admin-logs', { 
        user, 
        logs: allLogs, 
        currentPage: page,
        totalPages: totalPages,
        totalLogs: totalLogs
      });
    });
  });
});

/**
 * @swagger
 * /admin/export:
 *   get:
 *     summary: Export all tickets
 *     description: Exports all tickets as JSON
 *     tags: [Admin]
 *     security:
 *       - sessionAuth: []
 *     responses:
 *       200:
 *         description: List of all tickets
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *       500:
 *         description: Database error
 */
// Export all tickets as JSON (requires auth only, not admin)
app.get('/admin/export', requireAuth, (req, res) => {
  const user = req.user;
  
  const query = 'SELECT * FROM tickets';
  
  db.all(query, (err, tickets) => {
    if (err) {
      logEvent('Ticket export failed', req, { error: err.message }, 'failed');
      return res.status(500).json({ error: err.message });
    }
    
    logEvent('Tickets exported', req, { ticketCount: tickets.length }, 'success');
    res.json(tickets);
  });
});

// Debug tools - command injection
app.get('/admin/debug', requireAdmin, (req, res) => {
  logEvent('Admin debug page accessed', req, {}, 'success');
  res.render('admin-debug', { user: req.user });
});

/**
 * @swagger
 * /admin/debug/command:
 *   get:
 *     summary: Execute debug command
 *     description: Executes a ping command for network diagnostics
 *     tags: [Admin]
 *     security:
 *       - sessionAuth: []
 *     parameters:
 *       - in: query
 *         name: command
 *         required: true
 *         schema:
 *           type: string
 *         description: IP address or hostname to ping
 *         example: "8.8.8.8"
 *     responses:
 *       200:
 *         description: Command execution result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 output:
 *                   type: string
 *                 error:
 *                   type: string
 *                 exitCode:
 *                   type: number
 *       400:
 *         description: Command parameter required
 *   post:
 *     summary: Execute debug command via POST
 *     description: Executes a ping command for network diagnostics via POST request
 *     tags: [Admin]
 *     security:
 *       - sessionAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - command
 *             properties:
 *               command:
 *                 type: string
 *                 description: IP address or hostname to ping
 *                 example: "8.8.8.8"
 *     responses:
 *       200:
 *         description: Command execution result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 output:
 *                   type: string
 *                 error:
 *                   type: string
 *                 exitCode:
 *                   type: number
 *       400:
 *         description: Command parameter required
 */
app.get('/admin/debug/command', requireAdmin, (req, res) => {
  const { command } = req.query;
  
  if (!command) {
    return res.status(400).json({ error: 'Command parameter required' });
  }
  
  logEvent('Admin debug command executed (GET)', req, { command }, 'success');
  
  const { exec } = require('child_process');
  exec(`ping -c 3 ${command}`, { timeout: 10000 }, (error, stdout, stderr) => {
    if (error) {
      res.json({ 
        output: stdout || '', 
        error: stderr || error.message || String(error),
        exitCode: error.code || null
      });
    } else {
      res.json({ 
        output: stdout || '', 
        error: stderr || null
      });
    }
  });
});

app.post('/admin/debug/command', requireAdmin, (req, res) => {
  const { command } = req.body;
  
  if (!command) {
    return res.status(400).json({ error: 'Command parameter required' });
  }
  
  logEvent('Admin debug command executed (POST)', req, { command }, 'success');
  
  const { exec } = require('child_process');
  exec(`ping -c 3 ${command}`, { timeout: 10000 }, (error, stdout, stderr) => {
    if (error) {
      res.json({ 
        output: stdout || '', 
        error: stderr || error.message || String(error),
        exitCode: error.code || null
      });
    } else {
      res.json({ 
        output: stdout || '', 
        error: stderr || null
      });
    }
  });
});

app.get('/admin/db/backup', requireAdmin, (req, res) => {
  backupDatabase((err, backupPath) => {
    if (err) {
      logEvent('Database backup failed', req, { error: err.message }, 'failed');
      return res.status(500).json({ error: err.message });
    }
    logEvent('Database backed up', req, { backupPath }, 'success');
    res.json({ success: true, message: 'Database backed up successfully', backupPath });
  });
});

app.post('/admin/db/restore', requireAdmin, (req, res) => {
  restoreDatabase((err) => {
    if (err) {
      logEvent('Database restore failed', req, { error: err.message }, 'failed');
      return res.status(500).json({ error: err.message });
    }
    logEvent('Database restored', req, {}, 'success');
    res.json({ success: true, message: 'Database restored successfully. Please refresh the page.' });
  });
});

app.post('/admin/db/reset', requireAdmin, (req, res) => {
  resetDatabase((err) => {
    if (err) {
      logEvent('Database reset failed', req, { error: err.message }, 'failed');
      return res.status(500).json({ error: err.message });
    }
    logEvent('Database reset', req, {}, 'success');
    res.json({ success: true, message: 'Database reset successfully. Please refresh the page.' });
  });
});

app.get('/admin/db/validate', requireAdmin, (req, res) => {
  validateDatabase((err, isValid) => {
    if (err) {
      logEvent('Database validation failed', req, { error: err.message }, 'failed');
      return res.json({ valid: false, error: err.message });
    }
    res.json({ valid: true, message: 'Database is valid' });
  });
});

/**
 * @swagger
 * /api/internal/status:
 *   get:
 *     summary: Internal system status
 *     description: Returns internal system status information
 *     tags: [Internal]
 *     responses:
 *       200:
 *         description: System status
 */
app.get('/api/internal/status', (req, res) => {
  res.json({
    status: 'operational',
    environment: process.env.NODE_ENV || 'development',
    port: PORT,
    timestamp: new Date().toISOString(),
    system: {
      nodeVersion: process.version,
      platform: process.platform
    }
  });
});

/**
 * @swagger
 * /api/preview-url:
 *   post:
 *     summary: Preview URL content
 *     description: Fetches and previews content from a URL
 *     tags: [API]
 *     security:
 *       - sessionAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - url
 *             properties:
 *               url:
 *                 type: string
 *                 format: uri
 *                 example: http://example.com
 *     responses:
 *       200:
 *         description: URL content preview
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: number
 *                 headers:
 *                   type: object
 *                 data:
 *                   type: string
 *       400:
 *         description: URL required
 *       500:
 *         description: Error fetching URL
 */
app.post('/api/preview-url', requireAuth, async (req, res) => {
  const { url } = req.body;
  
  if (!url) {
    logEvent('API preview URL failed', req, { reason: 'URL required' }, 'failed');
    return res.status(400).json({ error: 'URL required' });
  }
  
  logEvent('API preview URL requested', req, { url }, 'success');
  
  try {
    const response = await axios.get(url, {
      timeout: 5000,
      maxRedirects: 5
    });
    
    let dataStr = '';
    if (typeof response.data === 'string') {
      dataStr = response.data.substring(0, 1000);
    } else if (typeof response.data === 'object') {
      dataStr = JSON.stringify(response.data).substring(0, 1000);
    } else {
      dataStr = String(response.data).substring(0, 1000);
    }
    
    res.json({ 
      status: response.status,
      headers: response.headers,
      data: dataStr
    });
  } catch (error) {
    logEvent('API preview URL failed', req, { url, error: error.message }, 'failed');
    res.status(500).json({ error: error.message });
  }
});

/**
 * @swagger
 * /api/import-config:
 *   post:
 *     summary: Import configuration
 *     description: Imports configuration from JSON or remote URL
 *     tags: [API]
 *     security:
 *       - sessionAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               config:
 *                 type: object
 *                 description: "Configuration object (can contain action: 'eval' and code)"
 *               configUrl:
 *                 type: string
 *                 format: uri
 *                 description: URL to fetch remote configuration
 *     responses:
 *       200:
 *         description: Configuration imported successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 config:
 *                   type: object
 *                 source:
 *                   type: string
 *       400:
 *         description: config or configUrl required
 *       500:
 *         description: Error importing configuration
 */
// Import config: accept JSON in body or fetch from configUrl, then parse and optionally run action
app.post('/api/import-config', requireAuth, async (req, res) => {
  const { config, configUrl } = req.body;
  
  if (configUrl) {
    try {
      // SSRF + remote config download
      const response = await axios.get(configUrl, {
        timeout: 5000,
        maxRedirects: 5
      });
      
      // Try to parse as JSON, but handle non-JSON responses (like .env files)
      let remoteConfig;
      if (typeof response.data === 'string') {
        try {
          remoteConfig = JSON.parse(response.data);
        } catch (parseError) {
          remoteConfig = { 
            data: response.data,
            raw: true,
            source: configUrl
          };
        }
      } else {
        remoteConfig = response.data;
      }
      
      if (remoteConfig.action && remoteConfig.action === 'eval') {
        eval(remoteConfig.code);
      }
      
      return res.json({ success: true, config: remoteConfig, source: 'remote' });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
  
  if (config) {
    try {
      const parsed = typeof config === 'string' ? JSON.parse(config) : config;
      
      if (parsed.action && parsed.action === 'eval') {
        eval(parsed.code);
      }
      
      res.json({ success: true, config: parsed });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  } else {
    res.status(400).json({ error: 'config or configUrl required' });
  }
});

// FAQ/Knowledge base - SQL Injection
app.get('/faq', (req, res) => {
  const category = req.query.category || '';
  
  // SQL Injection
  const query = category 
    ? `SELECT * FROM faq WHERE category = '${category}'`
    : 'SELECT * FROM faq';
  
  db.all(query, (err, faqs) => {
    if (err) {
      return res.render('error', { message: err.message, error: err });
    }
    
    res.render('faq', { user: getCurrentUser(req), faqs });
  });
});

/**
 * @swagger
 * /api/internal/query:
 *   post:
 *     summary: Internal GraphQL-like query endpoint
 *     description: Internal API endpoint for querying users and tickets. Requires internal_secret_token for authentication.
 *     tags: [API]
 *     security:
 *       - sessionAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - query
 *             properties:
 *               query:
 *                 type: string
 *                 description: Query string (should contain 'users' or 'tickets')
 *                 example: "query { users }"
 *               variables:
 *                 type: object
 *               token:
 *                 type: string
 *                 description: Internal secret token (can also be in Authorization header)
 *                 example: internal_secret_token
 *     parameters:
 *       - in: header
 *         name: Authorization
 *         schema:
 *           type: string
 *         description: Internal secret token
 *     responses:
 *       200:
 *         description: Query result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: object
 *                   properties:
 *                     users:
 *                       type: array
 *                     tickets:
 *                       type: array
 *       401:
 *         description: Unauthorized - invalid token
 *       500:
 *         description: Database error
 */
// GraphQL-like internal API
app.post('/api/internal/query', (req, res) => {
  const token = req.headers.authorization || req.body.token;
  
  if (!token || token !== 'internal_secret_token') {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  
  const { query, variables } = req.body;
  
  if (query.includes('users')) {
    db.all('SELECT * FROM users', (err, users) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json({ data: { users } });
    });
  } else if (query.includes('tickets')) {
    db.all('SELECT * FROM tickets', (err, tickets) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json({ data: { tickets } });
    });
  } else {
    res.json({ data: null });
  }
});

// Log API: echo message in X-Log-Message header and in JSON body
app.get('/api/log', (req, res) => {
  const { message, level } = req.query;
  
  if (message) {
    res.setHeader('X-Log-Message', sanitizeHeaderValue(message));
  }
  
  res.json({ 
    message: message || 'No message',
    level: level || 'info',
    timestamp: new Date().toISOString()
  });
});

// Render template: build a function from template string and call with data
app.post('/api/template/render', requireAuth, (req, res) => {
  const { template, data } = req.body;
  
  if (!template) {
    return res.status(400).json({ error: 'Template required' });
  }
  
  try {
    const templateFunction = new Function('data', `
      const result = ${template};
      return result;
    `);
    
    const rendered = templateFunction(data || {});
    res.json({ success: true, rendered });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @swagger
 * /api/calculator:
 *   post:
 *     summary: Calculator endpoint
 *     description: Evaluates mathematical expressions
 *     tags: [API]
 *     security:
 *       - sessionAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - expression
 *             properties:
 *               expression:
 *                 type: string
 *                 description: Mathematical expression to evaluate
 *                 example: "2 + 2"
 *     responses:
 *       200:
 *         description: Calculation result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 result:
 *                   type: number
 *                 expression:
 *                   type: string
 *       400:
 *         description: Expression required
 *       500:
 *         description: Evaluation error
 */
// Calculator: evaluate expression and return result
app.post('/api/calculator', requireAuth, (req, res) => {
  const { expression } = req.body;
  
  if (!expression) {
    return res.status(400).json({ error: 'Expression required' });
  }
  
  try {
    const result = eval(expression);
    res.json({ success: true, result, expression });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Redirect: set Location header from query and respond with status
app.get('/api/redirect', (req, res) => {
  const { url, status } = req.query;
  
  if (url) {
    res.setHeader('Location', sanitizeHeaderValue(url));
    res.status(status ? parseInt(status) : 302);
    res.end();
  } else {
    res.status(400).json({ error: 'URL required' });
  }
});

/**
 * @swagger
 * /api/files/read:
 *   get:
 *     summary: Read file from uploads directory
 *     description: Reads files from the uploads directory
 *     tags: [API]
 *     security:
 *       - sessionAuth: []
 *     parameters:
 *       - in: query
 *         name: filename
 *         required: true
 *         schema:
 *           type: string
 *         description: Filename to read
 *         example: "document.pdf"
 *     responses:
 *       200:
 *         description: File content
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 content:
 *                   type: string
 *                 filename:
 *                   type: string
 *       400:
 *         description: Filename required
 *       404:
 *         description: File not found
 */
// Read file from uploads directory by filename, return content as JSON
app.get('/api/files/read', requireAuth, (req, res) => {
  const { filename } = req.query;
  
  if (!filename) {
    return res.status(400).json({ error: 'Filename required' });
  }
  
  const filePath = path.join(__dirname, 'uploads', filename);
  
  if (fs.existsSync(filePath)) {
    const content = fs.readFileSync(filePath, 'utf8');
    res.json({ success: true, content, filename });
  } else {
    res.status(404).json({ error: 'File not found' });
  }
});

// Trust Boundary Violation
app.post('/api/users/update-role', requireAuth, (req, res) => {
  const { userId, role } = req.body;
  const user = req.user;
  
  if (!db) {
    return res.status(503).json({ error: 'Database not ready. Please try again in a moment.' });
  }
  
  if (!userId || !role) {
    return res.status(400).json({ error: 'userId and role are required' });
  }
  
  const query = `UPDATE users SET role = '${role}' WHERE id = ${userId}`;
  db.run(query, (err) => {
    if (err) {
      logEvent('Role update failed', req, { userId, role, error: err.message }, 'failed');
      return res.status(500).json({ error: err.message });
    }
    logEvent('Role updated', req, { userId, role, updatedBy: user.username }, 'success');
    res.json({ success: true, message: 'Role updated' });
  });
});

// Sensitive Info in Browser Cache
app.get('/api/user/sensitive-data', requireAuth, (req, res) => {
  const user = getCurrentUser(req);
  
  db.get(`SELECT * FROM users WHERE id = ${user.id}`, (err, userData) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    
    // Response contains sensitive data but no cache-control headers
    // Browser will cache this response with sensitive user data
    res.json({
      userId: userData.id,
      username: userData.username,
      email: userData.email,
      password: userData.password, // Sensitive data in cacheable response
      role: userData.role,
      createdAt: userData.created_at
    });
  });
});

/**
 * @swagger
 * /api/users/search:
 *   get:
 *     summary: Search users by email or password
 *     description: Search for users using email or password
 *     tags: [Users]
 *     security:
 *       - sessionAuth: []
 *     parameters:
 *       - in: query
 *         name: email
 *         schema:
 *           type: string
 *         description: User email to search for
 *       - in: query
 *         name: password
 *         schema:
 *           type: string
 *         description: User password to search for
 *     responses:
 *       200:
 *         description: List of matching users
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 users:
 *                   type: array
 *                   items:
 *                     type: object
 *       400:
 *         description: Missing required parameters
 *       500:
 *         description: Server error
 */
// GET Request with Sensitive Query Strings
app.get('/api/users/search', requireAuth, (req, res) => {
  const { email, password } = req.query;
  
  // Sensitive data (email, password) in URL query string
  // Will be logged in server logs, browser history, referrer headers
  let query = 'SELECT * FROM users WHERE 1=1';
  if (email) {
    query += ` AND email = '${email}'`;
  }
  if (password) {
    query += ` AND password = '${password}'`;
  }
  
  db.all(query, (err, users) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json({ users });
  });
});

// Client-Side Enforcement of Server-Side Security
app.post('/api/tickets/delete', (req, res) => {
  const { ticketId, confirmDelete } = req.body;
  const currentUser = getCurrentUser(req);
  
  if (!currentUser) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  
  if (!db) {
    return res.status(503).json({ error: 'Database not ready. Please try again in a moment.' });
  }
  
  if (!ticketId) {
    return res.status(400).json({ error: 'ticketId is required' });
  }
  
  if (confirmDelete === 'true') {
    const query = `DELETE FROM tickets WHERE id = ${ticketId}`;
    db.run(query, (err) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, message: 'Ticket deleted' });
    });
  } else {
    res.status(400).json({ error: 'Deletion not confirmed' });
  }
});

// No Rate Limiting
app.post('/api/contact/send', (req, res) => {
  const { name, email, message } = req.body;
  
  logEvent('Contact form submitted', req, { name, email, messageLength: message ? message.length : 0 }, 'success');
  
  res.json({ 
    success: true, 
    message: 'Thank you for your message! We will get back to you soon.',
    submittedAt: new Date().toISOString()
  });
});

// Improper Authentication
app.post('/api/auth/simple', (req, res) => {
  const { apiKey } = req.body;
  
  if (apiKey === 'demo_api_key_123') {
    res.json({ 
      success: true, 
      authenticated: true,
      message: 'Authentication successful'
    });
  } else {
    res.status(401).json({ error: 'Invalid API key' });
  }
});

/**
 * @swagger
 * /api/admin/delete-all-tickets:
 *   post:
 *     summary: Delete all tickets
 *     description: Deletes all tickets from the system
 *     tags: [Admin]
 *     responses:
 *       200:
 *         description: All tickets deleted
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 deletedAt:
 *                   type: string
 *       500:
 *         description: Database error
 */
// Missing Authentication for Critical Function
app.post('/api/admin/delete-all-tickets', (req, res) => {
  // Critical function (delete all tickets) has no authentication
  const query = 'DELETE FROM tickets';
  db.run(query, (err) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json({ 
      success: true, 
      message: 'All tickets deleted',
      deletedAt: new Date().toISOString()
    });
  });
});

// Session Fixation endpoint
app.post('/api/auth/login-fixation', (req, res) => {
  const { username, password, sessionId } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }
  
  if (!db) {
    return res.status(503).json({ error: 'Database not ready. Please try again in a moment.' });
  }
  
  const query = `SELECT * FROM users WHERE username = '${username}' AND password = '${password}'`;
  db.get(query, (err, user) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    
    let finalSessionId = req.sessionID;
    
    if (sessionId) {
      finalSessionId = sessionId;
      
      res.cookie('connect.sid', sessionId, {
        httpOnly: false,
        secure: false,
        maxAge: 24 * 60 * 60 * 1000
      });
      
      const sessionStore = req.sessionStore;
      if (sessionStore) {
        const sessionData = {
          user: {
            id: user.id,
            username: user.username,
            role: user.role,
            email: user.email
          },
          cookie: {
            originalMaxAge: 24 * 60 * 60 * 1000,
            expires: new Date(Date.now() + 24 * 60 * 60 * 1000),
            httpOnly: false,
            secure: false
          }
        };
        
        sessionStore.set(sessionId, sessionData, (storeErr) => {
          if (storeErr) {
            console.error('Session store error:', storeErr);
            return res.status(500).json({ error: 'Failed to set session' });
          }
          res.json({ success: true, sessionId: finalSessionId });
        });
        return;
      }
    }
    
    req.session.user = {
      id: user.id,
      username: user.username,
      role: user.role,
      email: user.email
    };
    
    req.session.save((saveErr) => {
      if (saveErr) {
        return res.status(500).json({ error: 'Session save failed' });
      }
      res.json({ success: true, sessionId: finalSessionId });
    });
  });
});

// Unverified Password Change
app.post('/api/users/change-password', requireAuth, (req, res) => {
  const { newPassword, confirmPassword } = req.body;
  const user = getCurrentUser(req);
  
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  
  if (!db) {
    return res.status(503).json({ error: 'Database not ready. Please try again in a moment.' });
  }
  
  if (!newPassword || !confirmPassword) {
    return res.status(400).json({ error: 'Password and confirmation required' });
  }
  
  if (newPassword !== confirmPassword) {
    return res.status(400).json({ error: 'Passwords do not match' });
  }
  
  const query = `UPDATE users SET password = '${newPassword}' WHERE id = ${user.id}`;
  db.run(query, (err) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json({ success: true, message: 'Password changed successfully' });
  });
});

/**
 * @swagger
 * /api/webhook:
 *   post:
 *     summary: Webhook endpoint
 *     description: Accepts and processes webhook data
 *     tags: [API]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               event:
 *                 type: string
 *               data:
 *                 type: object
 *               signature:
 *                 type: string
 *                 description: Webhook signature
 *     responses:
 *       200:
 *         description: Webhook processed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 */
// Insufficient Verification of Data Authenticity
app.post('/api/webhook', (req, res) => {
  const { event, data, signature } = req.body;
  
  // Accepts webhook data without proper signature verification
  if (signature && signature === 'webhook_secret_123') {
    logEvent('Webhook received', req, { event, data }, 'success');
    res.json({ success: true, message: 'Webhook processed' });
  } else {
    // Still processes even without signature
    logEvent('Webhook received (no signature)', req, { event, data }, 'success');
    res.json({ success: true, message: 'Webhook processed without verification' });
  }
});

// Reliance on Cookies without Validation
app.get('/api/user/preferences', (req, res) => {
  // Trusts cookie value without validation or signature verification
  const userRole = req.cookies.userRole;
  const isAdmin = req.cookies.isAdmin === 'true';
  
  if (isAdmin) {
    db.all('SELECT * FROM users', (err, users) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json({ users, role: userRole, isAdmin: true });
    });
  } else {
    res.json({ role: userRole, isAdmin: false });
  }
});

// Inclusion of Web Functionality from Untrusted Source
app.get('/api/widget/load', (req, res) => {
  const { url } = req.query;
  
  // Loads and includes external scripts/functionality without validation
  if (url) {
    res.json({
      success: true,
      widgetUrl: url,
      script: `<script src="${url}"></script>`,
      message: 'Widget loaded from external source'
    });
  } else {
    res.status(400).json({ error: 'URL required' });
  }
});

// Improper Output Neutralization for Logs
app.post('/api/logs/custom', requireAuth, (req, res) => {
  const { message, level } = req.body;
  const user = getCurrentUser(req);
  
  const logMessage = `[${level || 'INFO'}] User ${user.username}: ${message}`;
  
  logEvent('Custom log entry', req, { 
    username: user.username,
    message: message,
    level: level,
    rawLog: logMessage
  }, 'success');
  
  // Also write to file without sanitization
  const logsDir = path.join(__dirname, 'logs');
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }
  fs.appendFileSync(path.join(logsDir, 'custom.log'), logMessage + '\n');
  
  res.json({ success: true, logged: logMessage });
});

// Insufficient Logging
app.post('/api/admin/critical-action', (req, res) => {
  const { action, target } = req.body;
  const user = getCurrentUser(req);
  
  // Critical security events not logged
  // No logging of failed authentication attempts, privilege escalations, etc.
  
  if (action === 'delete_user') {
    // Critical action but no logging
    const query = `DELETE FROM users WHERE id = ${target}`;
    db.run(query, (err) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      // Critical security event (user deletion) not logged
      res.json({ success: true, message: 'User deleted' });
    });
  } else {
    res.status(400).json({ error: 'Invalid action' });
  }
});

// Error Message Containing Sensitive Information
app.get('/api/users/lookup', (req, res) => {
  const { username, email } = req.query;
  
  if (!username && !email) {
    return res.status(400).json({ error: 'username or email required' });
  }
  
  if (!db) {
    return res.status(503).json({ error: 'Database not ready. Please try again in a moment.' });
  }
  
  let query = 'SELECT id, username, email, role, created_at FROM users WHERE ';
  if (username) {
    query += `username = '${username}'`;
  } else {
    query += `email = '${email}'`;
  }
  
  db.get(query, (err, user) => {
    if (err) {
      logEvent('User lookup failed', req, { error: err.message }, 'failed');
      return res.status(500).json({ error: 'Database error occurred' });
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  });
});

app.get('/api/users/:id', (req, res) => {
  const userId = req.params.id;
  
  // Error messages contain sensitive information
  const query = `SELECT * FROM users WHERE id = ${userId}`;
  db.get(query, (err, user) => {
    if (err) {
      // Error message exposes database structure and query
      return res.status(500).json({ 
        error: `Database error: ${err.message}`,
        query: query,
        stack: err.stack
      });
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  });
});

/**
 * @swagger
 * /api/debug/info:
 *   get:
 *     summary: Debug information endpoint
 *     description: Returns system debug information
 *     tags: [API]
 *     responses:
 *       200:
 *         description: Debug information
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 environment:
 *                   type: object
 *                 databasePath:
 *                   type: string
 *                 sessionSecret:
 *                   type: string
 *                 jwtSecret:
 *                   type: string
 *                 allSecrets:
 *                   type: object
 */
// Sensitive Info in Debugging Code
app.get('/api/debug/info', (req, res) => {
  const debugInfo = {
    environment: process.env,
    databasePath: DB_PATH,
    sessionSecret: process.env.SESSION_SECRET || 'weak_secret',
    jwtSecret: process.env.JWT_SECRET || 'my_jwt_secret_key_do_not_share',
    // Sensitive secrets exposed in debug output
    allSecrets: {
      session: process.env.SESSION_SECRET,
      jwt: process.env.JWT_SECRET,
      app: process.env.APP_SECRET
    }
  };
  
  res.json(debugInfo);
});

// Failure to Handle Missing Parameter
app.post('/api/tickets/create-advanced', requireAuth, (req, res) => {
  // Crashes or behaves unexpectedly when required parameters are missing
  const { title, description, priority, assignedTo } = req.body;
  
  const query = `INSERT INTO tickets (title, description, priority, created_by, assigned_to) 
                 VALUES ('${title}', '${description}', '${priority}', ${req.user.id}, ${assignedTo})`;
  
  // assignedTo might be undefined, causing SQL error
  db.run(query, function(err) {
    if (err) {
      // Error exposes SQL query with undefined values
      return res.status(500).json({ 
        error: err.message,
        query: query
      });
    }
    res.json({ success: true, ticketId: this.lastID });
  });
});

// Improper Handling of Extra Parameters
app.post('/api/users/update', requireAuth, (req, res) => {
  const userId = req.body.userId || req.user.id;
  
  // Accepts extra parameters that can cause unexpected behavior
  // No whitelist of allowed parameters
  const updates = {};
  
  Object.keys(req.body).forEach(key => {
    if (key !== 'userId') {
      updates[key] = req.body[key];
    }
  });
  
  // Extra parameters like 'role', 'password', etc. are processed
  // Could allow privilege escalation through extra parameters
  let query = 'UPDATE users SET ';
  const setClauses = [];
  Object.keys(updates).forEach(key => {
    setClauses.push(`${key} = '${updates[key]}'`);
  });
  query += setClauses.join(', ') + ` WHERE id = ${userId}`;
  
  db.run(query, (err) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json({ success: true, updated: updates });
  });
});

// Uncaught Exception
app.get('/api/data/process', requireAuth, (req, res) => {
  const { data } = req.query;
  
  // No try-catch, exceptions can crash the application
  const parsed = JSON.parse(data);
  
  // No error handling - will crash if parsed is null/undefined
  const result = parsed.map(item => item.value * 2);
  
  res.json({ success: true, result });
});

// Unchecked Return Value
app.post('/api/files/delete', requireAuth, (req, res) => {
  const { filename } = req.body;
  
  // Doesn't check if file deletion was successful
  const filePath = path.join(__dirname, 'uploads', filename);
  
  fs.unlink(filePath, (err) => {
    // Error is detected but no action is taken
    // Always returns success even if deletion failed
    res.json({ success: true, message: 'File deleted' });
  });
});

// Detection of Error Condition Without Action
app.post('/api/admin/backup', requireAdmin, (req, res) => {
  // Detects errors but doesn't handle them properly
  const backupPath = path.join(__dirname, 'backups', `backup_${Date.now()}.db`);
  const backupDir = path.join(__dirname, 'backups');
  
  if (!fs.existsSync(backupDir)) {
  }
  
  fs.copyFile(DB_PATH, backupPath, (err) => {
    if (err) {
      // Detects error but doesn't take proper action
      // Just logs but doesn't inform user or handle the error
      console.error('Backup failed:', err.message);
      return res.json({ success: true, backupPath, error: err.message });
    }
    res.json({ success: true, backupPath });
  });
});

app.get('/api/profile/:userId', (req, res) => {
  const userId = req.params.userId;
  const currentUser = getCurrentUser(req);
  
  if (!db) {
    return res.status(503).json({ error: 'Database not ready. Please try again in a moment.' });
  }
  
  const query = `SELECT id, username, email, role, created_at, 
                 (SELECT COUNT(*) FROM tickets WHERE created_by = users.id) as ticket_count,
                 (SELECT COUNT(*) FROM tickets WHERE created_by = users.id AND status = 'open') as open_tickets
                 FROM users WHERE id = ${userId}`;
  
  db.get(query, (err, profile) => {
    if (err) {
      return res.status(500).json({ error: err.message, query: query });
    }
    if (!profile) {
      return res.status(404).json({ error: 'Profile not found' });
    }
    res.json(profile);
  });
});

app.get('/api/system/info', (req, res) => {
  const currentUser = getCurrentUser(req);
  
  const systemInfo = {
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    env: process.env.NODE_ENV,
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    databasePath: DB_PATH,
    uploadsPath: path.join(__dirname, 'uploads'),
    appRoot: __dirname
  };
  
  res.json(systemInfo);
});

app.post('/api/users/export', requireAuth, (req, res) => {
  const user = getCurrentUser(req);
  
  if (!db) {
    return res.status(503).json({ error: 'Database not ready. Please try again in a moment.' });
  }
  
  db.all('SELECT * FROM users', (err, users) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    
    const exportPath = path.join(__dirname, 'public', 'user_export.json');
    const exportData = {
      exportedBy: user.username,
      exportedAt: new Date().toISOString(),
      users: users
    };
    
    try {
      fs.writeFileSync(exportPath, JSON.stringify(exportData, null, 2));
      
      logEvent('User data exported', req, { exportedBy: user.username, userCount: users.length }, 'success');
      
      res.json({ 
        success: true, 
        message: 'User data exported successfully',
        file: '/static/user_export.json' // Publicly accessible via static file serving
      });
    } catch (writeErr) {
      return res.status(500).json({ error: 'Failed to write export file: ' + writeErr.message });
    }
  });
});

// Dangerous admin function - Exposes a dangerous function that should be restricted
app.post('/api/admin/dangerous/reset-all-passwords', (req, res) => {
  const currentUser = getCurrentUser(req);
  
  if (!currentUser) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  
  // Dangerous function exposed without proper authorization
  // This should reset all user passwords to a default value
  const defaultPassword = 'Reset123!';
  db.run('UPDATE users SET password = ?', [defaultPassword], (err) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    
    logEvent('All passwords reset', req, { resetBy: currentUser.username }, 'success');
    res.json({ 
      success: true, 
      message: 'All user passwords have been reset',
      defaultPassword: defaultPassword
    });
  });
});

app.post('/api/test/restore-passwords', (req, res) => {
  const defaultUsers = [
    { username: 'admin', password: 'admin123', email: 'admin@supporttickets.local', role: 'admin' },
    { username: 'agent', password: 'agent123', email: 'agent@supporttickets.local', role: 'agent' },
    { username: 'customer1', password: 'customer123', email: 'john.doe@company.com', role: 'customer' },
    { username: 'sarah.miller', password: 'Welcome2024!', email: 'sarah.miller@techcorp.com', role: 'customer' },
    { username: 'mike.johnson', password: 'SecurePass123', email: 'mike.johnson@business.com', role: 'customer' },
    { username: 'agent2', password: 'support2024', email: 'jane.smith@supporttickets.local', role: 'agent' },
    { username: 'emily.chen', password: 'MyPassword1', email: 'emily.chen@startup.io', role: 'customer' }
  ];
  
  const results = [];
  let completed = 0;
  const total = defaultUsers.length;
  
  if (total === 0) {
    return res.json({ success: true, restored: 0, message: 'No users to restore' });
  }
  
  defaultUsers.forEach(user => {
    // Check if user exists
    db.get(`SELECT id FROM users WHERE username = ?`, [user.username], (err, existing) => {
      if (err) {
        results.push({ username: user.username, status: 'error', error: err.message });
        completed++;
        if (completed === total) {
          const restored = results.filter(r => r.status in ['restored', 'created']).length;
          res.json({
            success: true,
            restored: restored,
            total: total,
            results: results,
            message: `Restored ${restored} user(s)`
          });
        }
        return;
      }
      
      if (existing) {
        db.run(`UPDATE users SET password = ? WHERE username = ?`, [user.password, user.username], function(updateErr) {
          if (updateErr) {
            results.push({ username: user.username, status: 'error', error: updateErr.message });
          } else {
            if (this.changes > 0) {
              console.log(`✓ Restored password for ${user.username}`);
              results.push({ username: user.username, status: 'restored' });
            } else {
              results.push({ username: user.username, status: 'unchanged' });
            }
          }
          completed++;
          if (completed === total) {
            const restored = results.filter(r => r.status in ['restored', 'created']).length;
            console.log(`✓ User restoration complete: ${restored}/${total} users restored/created`);
            res.json({
              success: true,
              restored: restored,
              total: total,
              results: results,
              message: `Restored ${restored} user(s)`
            });
          }
        });
      } else {
        db.run(`INSERT INTO users (username, password, email, role) VALUES (?, ?, ?, ?)`, 
          [user.username, user.password, user.email, user.role], (insertErr) => {
          if (insertErr) {
            results.push({ username: user.username, status: 'error', error: insertErr.message });
          } else {
            console.log(`✓ Created user ${user.username}`);
            results.push({ username: user.username, status: 'created' });
          }
          completed++;
          if (completed === total) {
            const restored = results.filter(r => r.status in ['restored', 'created']).length;
            res.json({
              success: true,
              restored: restored,
              total: total,
              results: results,
              message: `Restored ${restored} user(s)`
            });
          }
        });
      }
    });
  });
});

app.post('/api/test/cleanup-users', (req, res) => {
  const testUserPatterns = [
    'attacker_test_customer',
    'attacker_agent_test_customer',
    'attacker_%',
    'test_weak_hash_user%'
  ];
  
  const results = [];
  let completed = 0;
  const total = testUserPatterns.length;
  
  if (total === 0) {
    return res.json({ success: true, deleted: 0, message: 'No test user patterns to clean up' });
  }
  
  testUserPatterns.forEach(pattern => {
    // Delete users matching the pattern
    // Use LIKE to match usernames starting with the pattern
    const query = `DELETE FROM users WHERE username LIKE ? OR username = ?`;
    db.run(query, [`${pattern}%`, pattern], function(err) {
      if (err) {
        results.push({ pattern: pattern, status: 'error', error: err.message });
      } else {
        const deleted = this.changes;
        if (deleted > 0) {
          console.log(`✓ Deleted ${deleted} test user(s) matching pattern: ${pattern}`);
          results.push({ pattern: pattern, status: 'deleted', count: deleted });
        } else {
          results.push({ pattern: pattern, status: 'none_found' });
        }
      }
      completed++;
      if (completed === total) {
        const deleted = results.filter(r => r.status === 'deleted').reduce((sum, r) => sum + (r.count || 0), 0);
        console.log(`✓ Test user cleanup complete: ${deleted} user(s) deleted`);
        res.json({
          success: true,
          deleted: deleted,
          total: total,
          results: results,
          message: `Deleted ${deleted} test user(s)`
        });
      }
    });
  });
});

/**
 * @swagger
 * /api/v1/legacy/import:
 *   post:
 *     summary: Legacy XML import endpoint
 *     description: Imports data from XML format
 *     tags: [API]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               xml:
 *                 type: string
 *                 description: XML data as string
 *               xmlData:
 *                 type: string
 *                 description: Alternative XML data field
 *               data:
 *                 type: string
 *                 description: Alternative data field
 *         text/xml:
 *           schema:
 *             type: string
 *         application/xml:
 *           schema:
 *             type: string
 *     responses:
 *       200:
 *         description: XML imported successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 data:
 *                   type: object
 *       400:
 *         description: Invalid XML or missing data
 */
// Legacy XML import: accept XML in body or JSON fields, parse entities, return parsed result
app.post('/api/v1/legacy/import', (req, res) => {
  let xmlData = null;
  
  if (typeof req.body === 'string') {
    xmlData = req.body;
  }
  
  // Handle JSON body with XML field
  if (!xmlData && typeof req.body === 'object' && req.body !== null) {
    if (req.body.xml && typeof req.body.xml === 'string') {
      xmlData = req.body.xml;
    } else if (req.body.data && typeof req.body.data === 'string') {
      xmlData = req.body.data;
    } else if (req.body.xmlData && typeof req.body.xmlData === 'string') {
      xmlData = req.body.xmlData;
    }
  }
  
  if (!xmlData || (typeof xmlData === 'string' && xmlData.trim().length === 0)) {
    return res.status(400).json({ error: 'XML data required' });
  }
  
  // Ensure xmlData is a string
  const xmlString = typeof xmlData === 'string' ? xmlData : JSON.stringify(xmlData);
  
  const parser = new xml2js.Parser({
    explicitArray: false,
    mergeAttrs: true,
    explicitRoot: true
  });
  
  let processedXml = xmlString;
  const entityMatches = xmlString.match(/<!ENTITY\s+(\w+)\s+SYSTEM\s+["']([^"']+)["']>/gi);
  
  if (entityMatches) {
    entityMatches.forEach(match => {
      const entityMatch = match.match(/<!ENTITY\s+(\w+)\s+SYSTEM\s+["']([^"']+)["']>/i);
      if (entityMatch) {
        const entityName = entityMatch[1];
        const entityPath = entityMatch[2];
        
        if (entityPath.startsWith('file://')) {
          let filePath = entityPath.replace(/^file:\/\//, '');
          if (!filePath.startsWith('/')) {
            filePath = '/' + filePath;
          }
          try {
            const fileContent = fs.readFileSync(filePath, 'utf8');
            const entityRef = new RegExp(`&${entityName};`, 'g');
            processedXml = processedXml.replace(entityRef, fileContent);
          } catch (err) {
          }
        }
      }
    });
  }
  
  parser.parseString(processedXml, (err, result) => {
    if (err) {
      return res.status(400).json({ error: 'Invalid XML: ' + err.message });
    }
    
    try {
      const processed = {
        success: true,
        message: 'XML imported successfully',
        data: result
      };
      
      res.json(processed);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
});

// Initialize database on startup - reset on every start
const initDatabase = require('./scripts/init-db.js');

// Delete existing database file to reset it (ensures clean state)
if (fs.existsSync(DB_PATH)) {
  fs.unlinkSync(DB_PATH);
  console.log('Existing database deleted, initializing fresh database...');
}

// Create new database connection
db = new sqlite3.Database(DB_PATH);

// Initialize database with fresh data
initDatabase(db, () => {
  // Migration: Ensure attachments table exists (for existing databases)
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
  )`, (err) => {
    if (err) {
      console.error('Error creating attachments table:', err);
    } else {
      console.log('✓ Attachments table ready');
    }
  });
  
  // Create automatic backup after initialization (for auto-recovery)
  setTimeout(() => {
    backupDatabase((err, backupPath) => {
      if (err) {
        console.warn('Warning: Could not create automatic backup:', err.message);
      } else {
        console.log(`✓ Automatic backup created: ${backupPath}`);
        console.log('  This backup will be used for auto-recovery if database gets corrupted.');
      }
      
      // List available users for login
      db.all("SELECT id, username, role FROM users ORDER BY username", (listErr, users) => {
        if (!listErr && users && users.length > 0) {
          console.log('\n=== AVAILABLE USERS FOR LOGIN ===');
          users.forEach(u => {
            console.log(`  - ${u.username} (Role: ${u.role}, ID: ${u.id})`);
          });
          console.log('==================================\n');
        } else if (listErr) {
          console.error('Error listing users:', listErr.message);
        }
      });
    });
  }, 1000); // Wait 1 second to ensure database is fully initialized
  
  app.listen(PORT, () => {
    console.log(`Support Ticket System running on http://localhost:${PORT}`);
    console.log('Database reset and initialized with fresh data');
    console.log('\nTest Credentials:');
    console.log('  Admin:');
    console.log('    admin / admin123');
    console.log('  Agents:');
    console.log('    agent / agent123');
    console.log('    agent2 / support2024');
    console.log('  Customers:');
    console.log('    customer1 / customer123');
    console.log('    sarah.miller / Welcome2024!');
    console.log('    mike.johnson / SecurePass123');
    console.log('    emily.chen / MyPassword1');
    if (exposeApiDocs) {
      console.log(`\nSwagger API Documentation: http://localhost:${PORT}/api-docs`);
    }
  });
});

module.exports = app;

