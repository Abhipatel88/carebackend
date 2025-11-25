# Web Push Notification Setup Guide

This guide explains how to set up Chrome Web Push notifications for the Care Capital application.

## Backend Setup

### 1. Install Dependencies

The `web-push` package has been added to `package.json`. Install it by running:

```bash
cd Backend
npm install
```

### 2. VAPID Keys

VAPID keys are automatically generated on first run and saved to `vapid-keys.json`. You can also:

- Set them in `.env` file:

  ```
  VAPID_PUBLIC_KEY=your_public_key_here
  VAPID_PRIVATE_KEY=your_private_key_here
  VAPID_EMAIL=mailto:admin@carecapital.com
  ```

- Or use the generated keys from `vapid-keys.json`

### 3. Database Migration

Run the migration to create the `push_subscriptions` table:

```sql
-- Run this in Supabase SQL Editor
\i 'supabase/migrations/20250129000001_create_push_subscriptions_table.sql'
```

Or manually execute the SQL from:
`care-capital-project/supabase/migrations/20250129000001_create_push_subscriptions_table.sql`

## Frontend Setup

### 1. Service Worker

Create a service worker file: `public/sw.js`

```javascript
self.addEventListener("push", function (event) {
  const data = event.data ? event.data.json() : {};
  const title = data.title || "Care Capital Notification";
  const options = {
    body: data.message || "You have a new notification",
    icon: data.icon || "/icon.png",
    badge: data.badge || "/badge.png",
    tag: data.tag || "default",
    requireInteraction: data.requireInteraction || false,
    data: data.data || {},
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();

  const data = event.notification.data;
  if (data && data.investment_id) {
    event.waitUntil(
      clients.openWindow(`/admin/investments/view/${data.investment_id}`)
    );
  } else {
    event.waitUntil(clients.openWindow("/admin"));
  }
});
```

### 2. Register for Push Notifications

Add this code to your admin dashboard or a utility file:

```javascript
// utils/pushNotifications.js
const SERVER_URL = "http://localhost:1001"; // or your production URL

export async function registerPushNotifications(userId) {
  try {
    // Check if browser supports notifications
    if (!("Notification" in window)) {
      console.log("This browser does not support notifications");
      return false;
    }

    // Request permission
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      console.log("Notification permission denied");
      return false;
    }

    // Register service worker
    const registration = await navigator.serviceWorker.register("/sw.js");
    console.log("Service Worker registered:", registration);

    // Get VAPID public key from server
    const response = await fetch(`${SERVER_URL}/api/vapid-public-key`);
    const { publicKey } = await response.json();

    // Subscribe to push notifications
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });

    // Send subscription to server
    const subscribeResponse = await fetch(`${SERVER_URL}/api/subscribe`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...subscription,
        userId: userId,
        device_info: {
          userAgent: navigator.userAgent,
          platform: navigator.platform,
        },
      }),
    });

    const result = await subscribeResponse.json();
    if (result.success) {
      console.log("✅ Push notifications registered successfully");
      return true;
    } else {
      console.error("Failed to register:", result.error);
      return false;
    }
  } catch (error) {
    console.error("Error registering push notifications:", error);
    return false;
  }
}

// Helper function to convert VAPID key
function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/\-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function unregisterPushNotifications() {
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();

    if (subscription) {
      await subscription.unsubscribe();

      // Notify server
      await fetch(`${SERVER_URL}/api/unsubscribe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          endpoint: subscription.endpoint,
        }),
      });

      console.log("✅ Push notifications unregistered");
      return true;
    }
  } catch (error) {
    console.error("Error unregistering push notifications:", error);
    return false;
  }
}
```

### 3. Use in Your App

```typescript
// In your admin dashboard component
import { useEffect } from "react";
import { registerPushNotifications } from "@/utils/pushNotifications";
import { supabase } from "@/integrations/supabase/client";

useEffect(() => {
  const setupNotifications = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await registerPushNotifications(user.id);
    }
  };

  setupNotifications();
}, []);
```

## API Endpoints

### GET `/api/vapid-public-key`

Returns the VAPID public key needed for subscription.

### POST `/api/subscribe`

Registers a push subscription.

**Request Body:**

```json
{
  "endpoint": "https://fcm.googleapis.com/...",
  "keys": {
    "p256dh": "...",
    "auth": "..."
  },
  "userId": "user-uuid",
  "device_info": {
    "userAgent": "...",
    "platform": "..."
  }
}
```

### POST `/api/unsubscribe`

Unregisters a push subscription.

**Request Body:**

```json
{
  "endpoint": "https://fcm.googleapis.com/..."
}
```

### POST `/send-admin-chrome-notification`

Sends notifications to all registered subscriptions (automatically called when Plan A investments have 4 months remaining).

## Testing

1. Start the backend server:

   ```bash
   cd Backend
   npm start
   ```

2. Open your app in Chrome
3. Grant notification permission when prompted
4. Check the console for registration confirmation
5. Test by calling the notification endpoint or trigger a Plan A payment

## Troubleshooting

- **No notifications received**: Check browser console and server logs
- **Permission denied**: User must grant notification permission
- **Service worker not found**: Ensure `sw.js` is in the `public` folder
- **Invalid subscription**: Old subscriptions are automatically cleaned up

## Security Notes

- VAPID private key should never be exposed to the frontend
- Store VAPID keys securely (environment variables or secure file)
- Use HTTPS in production (required for Web Push)
