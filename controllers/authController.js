const crypto = require('crypto');
const User = require('../models/User');
const generateToken = require('../utils/generateToken');
const { asyncHandler } = require('../middleware/errorHandler');
const { OAuth2Client } = require('google-auth-library');
 
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
 
// POST /api/auth/signup
const signup = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;
 
  if (!name || !email || !password) {
    return res.status(400).json({ success: false, message: 'Name, email, and password are required' });
  }
  if (password.length < 6) {
    return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
  }
 
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    return res.status(409).json({ success: false, message: 'An account with this email already exists' });
  }
 
  const user = new User({ name, email: email.toLowerCase() });
  await user.setPassword(password);
  await user.save();
 
  const token = generateToken(user._id);
  res.status(201).json({ success: true, token, user: user.toSafeJSON() });
});
 
// POST /api/auth/login
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
 
  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Email and password are required' });
  }
 
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }
 
  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }
 
  const token = generateToken(user._id);
  res.status(200).json({ success: true, token, user: user.toSafeJSON() });
});
 
// GET /api/auth/me
const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({ success: true, user: req.user.toSafeJSON() });
});
 
// POST /api/auth/google
// Receives the ID token from Google Identity Services (frontend), verifies
// it server-side with Google's own library, then finds-or-creates the user
// and issues our own JWT exactly like a normal signup/login would.
const googleLogin = asyncHandler(async (req, res) => {
  const { credential } = req.body;
 
  if (!credential) {
    return res.status(400).json({ success: false, message: 'Missing Google credential' });
  }
 
  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid Google credential' });
  }
 
  const { email, name, sub: googleId } = payload;
 
  let user = await User.findOne({ email: email.toLowerCase() });
 
  if (!user) {
    // Brand new user signing up via Google - give them a random password hash
    // since our schema requires one, even though they'll only ever log in
    // via Google going forward.
    user = new User({ name: name || email.split('@')[0], email: email.toLowerCase(), googleId });
    await user.setPassword(crypto.randomBytes(32).toString('hex'));
    await user.save();
  } else if (!user.googleId) {
    // Existing password-based account signing in with Google for the first
    // time using the same email - just link the accounts.
    user.googleId = googleId;
    await user.save();
  }
 
  const token = generateToken(user._id);
  res.status(200).json({ success: true, token, user: user.toSafeJSON() });
});
 
module.exports = { signup, login, getMe, googleLogin };
 