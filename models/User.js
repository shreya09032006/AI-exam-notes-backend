const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
 
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    googleId: { type: String, default: null }, // set when the account was created/linked via Google Sign-In
    credits: { type: Number, default: 10 }, // free starter credits
    subscriptionPlan: { type: String, enum: ['free', 'starter', 'pro'], default: 'free' },
    stripeCustomerId: { type: String, default: null },
  },
  { timestamps: true }
);
 
userSchema.methods.setPassword = async function (plainPassword) {
  const salt = await bcrypt.genSalt(10);
  this.passwordHash = await bcrypt.hash(plainPassword, salt);
};
 
userSchema.methods.comparePassword = function (plainPassword) {
  return bcrypt.compare(plainPassword, this.passwordHash);
};
 
userSchema.methods.toSafeJSON = function () {
  return {
    id: this._id,
    name: this.name,
    email: this.email,
    credits: this.credits,
    subscriptionPlan: this.subscriptionPlan,
  };
};
 
module.exports = mongoose.model('User', userSchema);
 