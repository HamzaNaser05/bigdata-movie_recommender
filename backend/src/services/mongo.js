// One shared MongoDB client for the whole process.
const { MongoClient } = require('mongodb');

async function connectMongo({ mongoUri, mongoDatabase }) {
  const client = new MongoClient(mongoUri, {
    serverSelectionTimeoutMS: 5000,
    appName: 'movierec-backend',
  });
  await client.connect();
  const db = client.db(mongoDatabase);
  await db.command({ ping: 1 });
  return { client, db };
}

async function pingMongo(db) {
  try {
    await db.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

module.exports = { connectMongo, pingMongo };
