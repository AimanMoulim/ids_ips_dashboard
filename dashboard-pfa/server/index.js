const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '.env') })
const express = require('express')
const cors = require('cors')
const admin = require('firebase-admin')
const fs = require('fs')

const app = express()
app.use(cors())
app.use(express.json())

let adminInitialized = false

// Initialize Firebase Admin SDK
// Provide either SERVICE_ACCOUNT_PATH (path to JSON file) or SERVICE_ACCOUNT_JSON (raw JSON string)
const firebaseConfig = {}
const databaseUrl = process.env.DATABASE_URL
if (databaseUrl) {
  firebaseConfig.databaseURL = databaseUrl
}

if (process.env.SERVICE_ACCOUNT_PATH) {
  const serviceAccountPath = path.isAbsolute(process.env.SERVICE_ACCOUNT_PATH)
    ? process.env.SERVICE_ACCOUNT_PATH
    : path.resolve(__dirname, process.env.SERVICE_ACCOUNT_PATH)
  if (fs.existsSync(serviceAccountPath)) {
    try {
      const serviceAccount = require(serviceAccountPath)
      if (!serviceAccount.project_id || typeof serviceAccount.project_id !== 'string') {
        throw new Error('Service account JSON is invalid: missing required "project_id"')
      }
      admin.initializeApp({ credential: admin.credential.cert(serviceAccount), ...firebaseConfig })
      adminInitialized = true
    } catch (err) {
      console.error('Failed to initialize Firebase Admin with SERVICE_ACCOUNT_PATH:', err.message)
      console.error('Make sure you are using a Firebase service account private key JSON, not google-services.json.')
    }
  } else {
    console.warn(`SERVICE_ACCOUNT_PATH is set but file not found: ${serviceAccountPath}`)
  }
} else if (process.env.SERVICE_ACCOUNT_JSON) {
  try {
    const serviceAccount = JSON.parse(process.env.SERVICE_ACCOUNT_JSON)
    if (!serviceAccount.project_id || typeof serviceAccount.project_id !== 'string') {
      throw new Error('Service account JSON is invalid: missing required "project_id"')
    }
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount), ...firebaseConfig })
    adminInitialized = true
  } catch (err) {
    console.error('Failed to initialize Firebase Admin with SERVICE_ACCOUNT_JSON:', err.message)
    console.error('Make sure SERVICE_ACCOUNT_JSON contains a valid Firebase service account private key JSON.')
  }
} else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  try {
    admin.initializeApp(firebaseConfig)
    adminInitialized = true
  } catch (err) {
    console.error('Failed to initialize Firebase Admin with GOOGLE_APPLICATION_CREDENTIALS:', err.message)
  }
} else {
  console.warn('No Firebase service account provided. Set SERVICE_ACCOUNT_PATH or SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS')
}

app.get('/health', (req, res) => {
  res.json({ ok: true, firebaseAdmin: adminInitialized })
})

async function getFirstDeviceToken() {
  const snapshot = await admin.database().ref('/devices').once('value')
  const devices = snapshot.val()
  if (!devices || typeof devices !== 'object') {
    return null
  }

  for (const deviceId of Object.keys(devices)) {
    const device = devices[deviceId]
    if (device && typeof device.token === 'string' && device.token.length > 0) {
      return device.token
    }
  }

  return null
}

app.get('/token', async (req, res) => {
  if (!adminInitialized) {
    return res.status(500).send('Firebase Admin not initialized')
  }

  try {
    const token = await getFirstDeviceToken()
    if (!token) {
      return res.status(404).send('No token found in devices')
    }
    res.json({ token })
  } catch (err) {
    console.error(err)
    res.status(500).send(err.message || String(err))
  }
})

app.post('/send', async (req, res) => {
  const { title, body, token, payload } = req.body

  if (!title && !body) return res.status(400).send('title or body required')

  let targetToken = token
  if (!targetToken) {
    try {
      targetToken = await getFirstDeviceToken()
    } catch (err) {
      console.error('Failed to retrieve token from database:', err)
      return res.status(500).send('Failed to retrieve token from database')
    }
  }

  if (!targetToken) {
    return res.status(404).send('No token found in devices')
  }

  const dataPayload = {
    title: title || '',
    body: body || '',
  }

  if (payload && typeof payload === 'object') {
    Object.assign(dataPayload, payload)
  } else if (payload && typeof payload === 'string') {
    dataPayload.payload = payload
  }

  const message = {
    token: targetToken,
    data: dataPayload,
    android: {
      priority: 'high',
    },
  }

  try {
    const result = await admin.messaging().send(message)
    res.json({ success: true, result, token: targetToken })
  } catch (err) {
    console.error(err)
    res.status(500).send(err.message || String(err))
  }
})

const port = Number(process.env.PORT || 4011)
const tryPorts = [port, port + 1, port + 2]

function listenOnPort(index = 0) {
  if (index >= tryPorts.length) {
    console.error(`Unable to start server: all ports busy: ${tryPorts.join(', ')}`)
    process.exit(1)
    return
  }

  const currentPort = tryPorts[index]
  const server = app.listen(currentPort, () => {
    console.log('FCM server listening on', currentPort)
  })

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`Port ${currentPort} in use, trying ${tryPorts[index + 1] || 'none'}`)
      listenOnPort(index + 1)
    } else {
      console.error('Server error:', err)
      process.exit(1)
    }
  })
}

listenOnPort()
