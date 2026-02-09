const path = require('path');
const fs = require('fs');

/**
 * Sets up FTP directory browsing routes
 * VULNERABILITY: Directory browsing exposes sensitive backup files
 * @param {Express} app - Express application instance
 */
function setupFtpRoutes(app) {
  // Misconfigured FTP folder with directory browsing enabled
  app.get('/ftp', (req, res) => {
    const ftpPath = path.join(__dirname, '..', 'public', 'ftp');
    
    // If requesting a specific file, serve it
    if (req.query.file) {
      const filePath = path.join(ftpPath, req.query.file);
      // Basic path traversal protection (but still vulnerable)
      if (!filePath.startsWith(ftpPath)) {
        return res.status(403).send('Access denied');
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        return res.sendFile(filePath);
      }
      return res.status(404).send('File not found');
    }
    
    // Directory browsing - list all files
    if (!fs.existsSync(ftpPath)) {
      fs.mkdirSync(ftpPath, { recursive: true });
    }
    
    try {
      const files = fs.readdirSync(ftpPath);
      const fileList = files.map(file => {
        const filePath = path.join(ftpPath, file);
        const stats = fs.statSync(filePath);
        return {
          name: file,
          size: stats.size,
          modified: stats.mtime.toISOString(),
          isDirectory: stats.isDirectory()
        };
      });
      
      // Generate HTML directory listing (FTP-style)
      let html = '<!DOCTYPE html><html><head><title>Index of /ftp</title>';
      html += '<style>body{font-family:monospace;margin:40px;}table{width:100%;border-collapse:collapse;}';
      html += 'th,td{padding:8px;text-align:left;border-bottom:1px solid #ddd;}th{background-color:#f2f2f2;}</style></head>';
      html += '<body><h1>Index of /ftp</h1><table><tr><th>Name</th><th>Size</th><th>Last Modified</th></tr>';
      
      fileList.forEach(file => {
        const size = file.isDirectory ? '-' : (file.size + ' bytes');
        const link = file.isDirectory ? file.name + '/' : `/ftp?file=${encodeURIComponent(file.name)}`;
        html += `<tr><td><a href="${link}">${file.name}</a></td><td>${size}</td><td>${file.modified}</td></tr>`;
      });
      
      html += '</table></body></html>';
      res.send(html);
    } catch (err) {
      res.status(500).send('Error reading directory: ' + err.message);
    }
  });

  // Also allow direct file access via /ftp/filename
  app.get('/ftp/:filename', (req, res) => {
    const ftpPath = path.join(__dirname, '..', 'public', 'ftp');
    const filePath = path.join(ftpPath, req.params.filename);
    
    // Basic path traversal protection (but still vulnerable)
    if (!filePath.startsWith(ftpPath)) {
      return res.status(403).send('Access denied');
    }
    
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      res.sendFile(filePath);
    } else {
      res.status(404).send('File not found');
    }
  });
}

module.exports = {
  setupFtpRoutes
};

