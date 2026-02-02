#!/usr/bin/env bun

// Script to add shebang to built file
import { readFileSync, writeFileSync } from 'fs';

const filePath = './build/index.js';
const content = readFileSync(filePath, 'utf-8');

// Add shebang if not present
if (!content.startsWith('#!/usr/bin/env bun')) {
  const newContent = '#!/usr/bin/env bun\n' + content;
  writeFileSync(filePath, newContent);
  console.log('Shebang added to build/index.js');
} else {
  console.log('Shebang already present');
}
