/**
 * Create an admin user if missing.
 * Usage: SEED_ADMIN_EMAIL=a@b.com SEED_ADMIN_PASSWORD='secret123' npm run seed:admin
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { User } = require('../src/models/User');

async function main() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/hackathon';
  const email = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || '';
  const rounds = parseInt(process.env.BCRYPT_ROUNDS || '10', 10);

  if (!email || !password) {
    // eslint-disable-next-line no-console
    console.error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD');
    process.exit(1);
  }
  if (password.length < 8) {
    // eslint-disable-next-line no-console
    console.error('Password must be at least 8 characters');
    process.exit(1);
  }

  await mongoose.connect(uri);
  const existing = await User.findOne({ email }).exec();
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
      // eslint-disable-next-line no-console
      console.log('Updated existing user to admin:', email);
    } else {
      // eslint-disable-next-line no-console
      console.log('Admin already exists:', email);
    }
    await mongoose.disconnect();
    return;
  }

  const passwordHash = await bcrypt.hash(password, rounds);
  await User.create({ email, passwordHash, role: 'admin' });
  // eslint-disable-next-line no-console
  console.log('Admin user created:', email);
  await mongoose.disconnect();
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
