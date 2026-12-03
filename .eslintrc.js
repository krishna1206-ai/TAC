module.exports = {
  root: true,
  extends: '@react-native',
  overrides: [
    {
      // Server code (Vercel functions), Node scripts and their tests run on Node.
      files: ['api/**/*.js', 'scripts/**/*.js', '__tests__/adminAuth.test.js', '__tests__/api.test.js', '__tests__/dbSupabase.test.js', '__tests__/sms.test.js'],
      env: { node: true },
    },
  ],
};
