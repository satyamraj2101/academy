// The engine leaves paid providers out of every route unless AI_ALLOW_PAID is set (true zero spend). These tests exercise the provider mechanics with stand-in
// paid providers (meta, modal, anthropic ...), so they switch it on. test/zerospend.test.mjs is the one that checks the default.
process.env.AI_ALLOW_PAID = '1';
