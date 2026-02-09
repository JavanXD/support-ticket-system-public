#!/usr/bin/env node
/**
 * Test Login Script
 * Tests if login is working after database reset
 */

const http = require('http');

const BASE_URL = 'http://localhost:8080';
const TEST_CREDENTIALS = {
  username: 'admin',
  password: 'admin123'
};

console.log('Testing login functionality...');
console.log('');

// Test login
const postData = `username=${encodeURIComponent(TEST_CREDENTIALS.username)}&password=${encodeURIComponent(TEST_CREDENTIALS.password)}`;

const options = {
  hostname: 'localhost',
  port: 8080,
  path: '/login',
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    'Content-Length': Buffer.byteLength(postData)
  }
};

const req = http.request(options, (res) => {
  console.log(`Status Code: ${res.statusCode}`);
  console.log(`Headers:`, res.headers);
  console.log('');
  
  let data = '';
  res.on('data', (chunk) => {
    data += chunk;
  });
  
  res.on('end', () => {
    if (res.statusCode === 302) {
      const location = res.headers.location;
      console.log('✓ Login successful! Redirected to:', location);
      if (location === '/dashboard' || location.startsWith('/dashboard')) {
        console.log('✓ Login is working correctly!');
        process.exit(0);
      } else if (location === '/login') {
        console.log('✗ Login failed - redirected back to login');
        console.log('');
        console.log('Response preview:', data.substring(0, 500));
        process.exit(1);
      }
    } else if (res.statusCode === 200) {
      if (data.includes('Invalid username or password') || data.includes('Database error')) {
        console.log('✗ Login failed');
        console.log('');
        if (data.includes('Database error')) {
          console.log('Database error detected!');
          const errorMatch = data.match(/Database error: ([^<]+)/);
          if (errorMatch) {
            console.log('Error:', errorMatch[1]);
          }
        } else {
          console.log('Invalid credentials or database issue');
        }
        process.exit(1);
      } else {
        console.log('? Unexpected response');
        console.log('Response preview:', data.substring(0, 500));
        process.exit(1);
      }
    } else {
      console.log('✗ Unexpected status code:', res.statusCode);
      process.exit(1);
    }
  });
});

req.on('error', (e) => {
  console.error('✗ Request error:', e.message);
  console.error('Make sure the server is running on port 8080');
  process.exit(1);
});

req.write(postData);
req.end();

