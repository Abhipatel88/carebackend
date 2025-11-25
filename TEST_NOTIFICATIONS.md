# Testing Chrome Notifications with cURL

## Prerequisites

1. Make sure the backend server is running on `http://localhost:1001`
2. Ensure you have registered at least one push subscription (via frontend)
3. Check subscriptions: `GET http://localhost:1001/api/subscriptions`

## Test Commands

### 1. Get VAPID Public Key

```bash
curl -X GET http://localhost:1001/api/vapid-public-key
```

### 2. Check Health Status

```bash
curl -X GET http://localhost:1001/api/health
```

### 3. List All Subscriptions

```bash
curl -X GET http://localhost:1001/api/subscriptions
```

### 4. Test Admin Chrome Notification (Plan A - 4 Months Remaining)

```bash
curl -X POST http://localhost:1001/send-admin-chrome-notification \
  -H "Content-Type: application/json" \
  -d '{
    "title": "⚠️ Last 4 Payment(s) Remaining",
    "body": "Investment INV-2024-001 for John Doe has only 4 payment(s) remaining. Investment will complete soon!",
    "investmentCode": "INV-2024-001",
    "clientName": "John Doe",
    "remainingPayments": 4,
    "notificationType": "investment_completion_alert",
    "investmentId": "123e4567-e89b-12d3-a456-426614174000"
  }'
```

### 5. Test Admin Chrome Notification (Plan A - 3 Months Remaining)

```bash
curl -X POST http://localhost:1001/send-admin-chrome-notification \
  -H "Content-Type: application/json" \
  -d '{
    "title": "⚠️ Last 3 Payment(s) Remaining",
    "body": "Investment INV-2024-002 for Jane Smith has only 3 payment(s) remaining. Investment will complete soon!",
    "investmentCode": "INV-2024-002",
    "clientName": "Jane Smith",
    "remainingPayments": 3,
    "notificationType": "investment_completion_alert",
    "investmentId": "223e4567-e89b-12d3-a456-426614174001"
  }'
```

### 6. Test Simple Notification

```bash
curl -X POST http://localhost:1001/send-admin-chrome-notification \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Test Notification",
    "body": "This is a test notification from Care Capital",
    "notificationType": "test"
  }'
```

### 7. Test with Minimal Data

```bash
curl -X POST http://localhost:1001/send-admin-chrome-notification \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Investment Alert",
    "body": "You have a new investment notification"
  }'
```

## Windows PowerShell Commands

If you're using PowerShell on Windows, use these commands:

### Test Admin Chrome Notification

```powershell
Invoke-RestMethod -Uri "http://localhost:1001/send-admin-chrome-notification" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{
    "title": "⚠️ Last 4 Payment(s) Remaining",
    "body": "Investment INV-2024-001 for John Doe has only 4 payment(s) remaining. Investment will complete soon!",
    "investmentCode": "INV-2024-001",
    "clientName": "John Doe",
    "remainingPayments": 4,
    "notificationType": "investment_completion_alert",
    "investmentId": "123e4567-e89b-12d3-a456-426614174000"
  }'
```

### Get VAPID Public Key

```powershell
Invoke-RestMethod -Uri "http://localhost:1001/api/vapid-public-key" -Method GET
```

### Check Health

```powershell
Invoke-RestMethod -Uri "http://localhost:1001/api/health" -Method GET
```

### List Subscriptions

```powershell
Invoke-RestMethod -Uri "http://localhost:1001/api/subscriptions" -Method GET
```

## Expected Response

Successful response should look like:

```json
{
  "success": true,
  "message": "Admin notification processed successfully",
  "notification_id": "uuid-here",
  "sent_to": 3,
  "web_push_sent": 2,
  "web_push_failed": 0,
  "title": "⚠️ Last 4 Payment(s) Remaining",
  "body": "Investment INV-2024-001 for John Doe has only 4 payment(s) remaining...",
  "investmentCode": "INV-2024-001",
  "clientName": "John Doe",
  "remainingPayments": 4
}
```

## Troubleshooting

1. **No subscriptions found**:

   - Make sure you've registered for push notifications in the browser
   - Check `/api/subscriptions` endpoint

2. **Web Push failed**:

   - Check browser console for errors
   - Verify service worker is registered
   - Ensure notification permission is granted

3. **Connection refused**:

   - Verify server is running on port 1001
   - Check firewall settings

4. **Invalid subscription**:
   - Old subscriptions are automatically cleaned up
   - Re-register for push notifications

## Testing Flow

1. Start backend server: `cd Backend && npm start`
2. Open your app in Chrome and register for notifications
3. Check subscriptions: `GET /api/subscriptions`
4. Send test notification using one of the cURL commands above
5. Check Chrome for the notification popup
