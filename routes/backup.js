const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

/**
 * Creates backup.zip file if it doesn't exist (for V-20 vulnerability test)
 * This creates a zip file containing a password.txt file with sensitive data
 */
function createBackupZip() {
  const backupZipPath = path.join(__dirname, '..', 'public', 'backup.zip');
  
  // Only create if it doesn't exist
  if (fs.existsSync(backupZipPath)) {
    return;
  }
  
  try {
    // Create password.txt with sensitive data (same as Dockerfile)
    const passwordContent = 'super_secret_backup_password_2024';
    const tempPasswordFile = path.join(__dirname, '..', 'password.txt');
    
    // Write password file
    fs.writeFileSync(tempPasswordFile, passwordContent);
    
    // Try to create zip using system zip command
    try {
      const zipCommand = process.platform === 'win32' ? 'powershell Compress-Archive' : 'zip';
      if (process.platform === 'win32') {
        // Windows PowerShell
        execSync(`powershell Compress-Archive -Path "${tempPasswordFile}" -DestinationPath "${backupZipPath}" -Force`, { stdio: 'ignore' });
      } else {
        // Unix/Linux/Mac
        execSync(`cd "${path.join(__dirname, '..')}" && zip "${backupZipPath}" password.txt`, { stdio: 'ignore' });
      }
      
      // Clean up temp file
      if (fs.existsSync(tempPasswordFile)) {
        fs.unlinkSync(tempPasswordFile);
      }
      
      console.log('✓ Created backup.zip file in public/ directory');
    } catch (zipError) {
      // If zip command fails, create a simple zip file manually
      // This is a minimal ZIP file structure
      const zipHeader = Buffer.from([
        0x50, 0x4B, 0x03, 0x04, // Local file header signature
        0x14, 0x00, // Version needed to extract
        0x00, 0x00, // General purpose bit flag
        0x00, 0x00, // Compression method (stored)
        0x00, 0x00, 0x00, 0x00, // Last mod file time & date
        0x00, 0x00, 0x00, 0x00, // CRC-32
        0x00, 0x00, 0x00, 0x00, // Compressed size
        0x00, 0x00, 0x00, 0x00, // Uncompressed size
        0x0C, 0x00, // Filename length (12)
        0x00, 0x00  // Extra field length
      ]);
      
      const filename = Buffer.from('password.txt', 'utf8');
      const fileContent = Buffer.from(passwordContent, 'utf8');
      
      // Calculate sizes
      const uncompressedSize = fileContent.length;
      const compressedSize = uncompressedSize;
      const filenameLength = filename.length;
      
      // Update sizes in header
      zipHeader.writeUInt32LE(compressedSize, 18);
      zipHeader.writeUInt32LE(uncompressedSize, 22);
      zipHeader.writeUInt16LE(filenameLength, 26);
      
      // Central directory header
      const centralDir = Buffer.from([
        0x50, 0x4B, 0x01, 0x02, // Central file header signature
        0x14, 0x00, // Version made by
        0x14, 0x00, // Version needed to extract
        0x00, 0x00, // General purpose bit flag
        0x00, 0x00, // Compression method
        0x00, 0x00, 0x00, 0x00, // Last mod file time & date
        0x00, 0x00, 0x00, 0x00, // CRC-32
        0x00, 0x00, 0x00, 0x00, // Compressed size
        0x00, 0x00, 0x00, 0x00, // Uncompressed size
        0x0C, 0x00, // Filename length
        0x00, 0x00, // Extra field length
        0x00, 0x00, // File comment length
        0x00, 0x00, // Disk number start
        0x00, 0x00, // Internal file attributes
        0x00, 0x00, 0x00, 0x00, // External file attributes
        0x00, 0x00, 0x00, 0x00  // Relative offset of local header
      ]);
      
      // Update sizes in central directory
      centralDir.writeUInt32LE(compressedSize, 20);
      centralDir.writeUInt32LE(uncompressedSize, 24);
      centralDir.writeUInt16LE(filenameLength, 28);
      centralDir.writeUInt32LE(zipHeader.length, 42);
      
      // End of central directory record
      const endOfCentralDir = Buffer.from([
        0x50, 0x4B, 0x05, 0x06, // End of central directory signature
        0x00, 0x00, // Number of this disk
        0x00, 0x00, // Number of disk with start of central directory
        0x01, 0x00, // Total number of entries in central directory on this disk
        0x01, 0x00, // Total number of entries in central directory
        0x00, 0x00, 0x00, 0x00, // Size of central directory
        0x00, 0x00, 0x00, 0x00, // Offset of start of central directory
        0x00, 0x00  // ZIP file comment length
      ]);
      
      // Calculate offsets
      const localHeaderOffset = 0;
      const centralDirOffset = zipHeader.length + filename.length + compressedSize;
      const endOfCentralDirOffset = centralDirOffset + centralDir.length + filename.length;
      
      // Update offsets
      centralDir.writeUInt32LE(localHeaderOffset, 42);
      endOfCentralDir.writeUInt32LE(centralDir.length + filename.length, 12);
      endOfCentralDir.writeUInt32LE(centralDirOffset, 16);
      
      // Combine all parts
      const zipFile = Buffer.concat([
        zipHeader,
        filename,
        fileContent,
        centralDir,
        filename,
        endOfCentralDir
      ]);
      
      // Write zip file
      fs.writeFileSync(backupZipPath, zipFile);
      
      // Clean up temp file
      if (fs.existsSync(tempPasswordFile)) {
        fs.unlinkSync(tempPasswordFile);
      }
      
      console.log('✓ Created backup.zip file in public/ directory (manual method)');
    }
  } catch (error) {
    console.warn('⚠️  Could not create backup.zip file:', error.message);
    console.warn('   The V-20 vulnerability test may fail if backup.zip is not accessible');
  }
}

/**
 * Sets up backup.zip routes
 * @param {Express} app - Express application instance
 */
function setupBackupRoutes(app) {
  // Backup file accessible
  app.get('/backup.zip', (req, res) => {
    const backupPath = path.join(__dirname, '..', 'public', 'backup.zip');
    if (fs.existsSync(backupPath)) {
      res.sendFile(backupPath);
    } else {
      res.status(404).send('Not found');
    }
  });
}

module.exports = {
  createBackupZip,
  setupBackupRoutes
};

