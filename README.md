# FCM Notification Server

## Setup

1. Install dependencies:
```bash
npm install
```

2. Get Firebase service account credentials:
   - Go to Firebase Console → Project Settings → Service Accounts
   - Generate new private key (downloads JSON file)
   - Copy credentials to .env file

3. Update .env with your Firebase credentials

4. Start server:
```bash
npm start
```

## Usage

Server runs on http://localhost:3001

Endpoint: POST /send-notification
Body: { tokens: ["token1", "token2"], title: "Title", body: "Message" }