const mongoose = require('mongoose');

const ROLES = ['user', 'admin'];

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 320,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ROLES,
      default: 'user',
    },
  },
  { timestamps: true }
);

userSchema.index({ email: 1 });

const User = mongoose.models.User || mongoose.model('User', userSchema);

module.exports = { User, ROLES };
