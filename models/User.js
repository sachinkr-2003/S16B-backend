import crypto from 'crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    username: { type: String, trim: true, sparse: true, unique: true },
    phone: { type: String, trim: true, sparse: true, unique: true },
    email: { type: String, lowercase: true, trim: true, sparse: true, unique: true },
    password: { type: String, required: true, minlength: 6, select: false },
    paymentPassword: { type: String, select: false, default: null },
    hasPaymentPassword: { type: Boolean, default: false },
    balance: { type: Number, default: 0, min: 0 },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    adminRole: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminRole', default: null },
    status: { type: String, enum: ['active', 'suspended', 'banned'], default: 'active' },
    referralCode: { type: String, unique: true, sparse: true, trim: true },
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

userSchema.pre('save', async function onSave(next) {
  if (!this.referralCode) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const bytes = crypto.randomBytes(6);
      let suffix = '';
      for (let i = 0; i < 6; i += 1) {
        suffix += alphabet[bytes[i] % alphabet.length];
      }
      const candidate = `REF${suffix}`;
      const exists = await this.constructor.exists({ referralCode: candidate });
      if (!exists) {
        this.referralCode = candidate;
        break;
      }
    }
    if (!this.referralCode) {
      this.referralCode = `REF${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    }
  }
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, 10);
  }
  if (this.isModified('paymentPassword')) {
    if (this.paymentPassword) {
      this.paymentPassword = await bcrypt.hash(this.paymentPassword, 10);
      this.hasPaymentPassword = true;
    } else {
      this.hasPaymentPassword = false;
    }
  }
  next();
});

userSchema.methods.matchPassword = function matchPassword(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.matchPaymentPassword = function matchPaymentPassword(candidatePassword) {
  if (!this.paymentPassword || !candidatePassword) return Promise.resolve(false);
  return bcrypt.compare(String(candidatePassword), this.paymentPassword);
};

userSchema.methods.hasPermission = function hasPermission(permission) {
  if (this.role !== 'admin') return false;
  // Unpopulated ObjectId or missing adminRole must fail closed unless explicitly Super Admin
  if (!this.adminRole || typeof this.adminRole !== 'object' || !this.adminRole.slug) {
    return false;
  }
  if (this.adminRole.slug === 'super-admin' || this.adminRole.isSystem) return true;
  if (!permission) return true;
  const aliases = [permission];
  if (permission === 'dashboard') aliases.push('dashboard_view');
  if (permission === 'dashboard_view') aliases.push('dashboard');
  return Array.isArray(this.adminRole.permissions) && aliases.some((p) => this.adminRole.permissions.includes(p));
};

const User = mongoose.model('User', userSchema);

export default User;
