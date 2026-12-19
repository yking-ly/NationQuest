require('dotenv').config({ quiet: true });

module.exports = (_request, response) => {
  const enabled = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY);
  response.json({
    auth: enabled ? {
      enabled: true,
      url: process.env.SUPABASE_URL,
      publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY
    } : { enabled: false }
  });
};
