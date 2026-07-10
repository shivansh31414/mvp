import fs from 'fs';
import path from 'path';

const filePath = path.join(process.cwd(), 'dist/server/wrangler.json');

if (fs.existsSync(filePath)) {
  try {
    const fileData = fs.readFileSync(filePath, 'utf8');
    const json = JSON.parse(fileData);
    if (json.assets) {
      delete json.assets;
      fs.writeFileSync(filePath, JSON.stringify(json, null, 2), 'utf8');
      console.log('Successfully removed reserved "assets" binding from generated wrangler.json');
    } else {
      console.log('No reserved "assets" binding found in wrangler.json, skipping patch');
    }
  } catch (error) {
    console.error('Error patching wrangler.json:', error);
  }
} else {
  console.log('Generated wrangler.json not found at ' + filePath + ', skipping patch');
}
