# Admin Notification Flow - Complete Explanation

## 🔄 Complete Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│              ADMIN NOTIFICATION FLOW                            │
└─────────────────────────────────────────────────────────────────┘

1. TRIGGER: Payment Processed (ViewInvestment.tsx)
   │
   ├─> Payment marked as paid
   ├─> Check remaining payments
   └─> If ≤ 4 payments remaining:
       │
       └─> POST /send-admin-chrome-notification
           │
           └─> Backend receives request

2. BACKEND: Get Admin Users (server.js:488-516)
   │
   ├─> Query roles table → Get "admin" role ID
   ├─> Query users table → Get all users with admin role_id
   ├─> Filter: is_active = true, is_deleted = false
   └─> Result: Array of admin user IDs
       │
       Example: ["admin-uuid-1", "admin-uuid-2", "admin-uuid-3"]

3. BACKEND: Store Notification in Database (server.js:551-665)
   │
   ├─> Create notification record
   ├─> Set sent_to = [all admin user IDs]
   ├─> Store in notifications table
   └─> Get notification_id

4. BACKEND: Get Admin Push Subscriptions (server.js:672-677) ⚠️ FIXED
   │
   ├─> Query push_subscriptions table
   ├─> Filter: user_id IN [admin user IDs]  ← THIS WAS MISSING!
   └─> Result: Only subscriptions belonging to admin users
       │
       Example: [
         { endpoint: "...", keys: {...}, user_id: "admin-uuid-1" },
         { endpoint: "...", keys: {...}, user_id: "admin-uuid-2" }
       ]

5. BACKEND: Send Web Push (server.js:698-736)
   │
   ├─> For each admin subscription:
   │   ├─> Prepare notification payload
   │   ├─> Call webpush.sendNotification()
   │   └─> Track success/failure
   │
   └─> Result: Notifications sent to all admin devices

6. BROWSER: Receive Push (sw.js)
   │
   ├─> Service Worker receives push event
   ├─> Parse notification data
   ├─> Show browser notification
   └─> User clicks → Opens investment page
```

## 🔍 What Was Wrong (Before Fix)

### Problem:

```javascript
// OLD CODE - Gets ALL subscriptions (clients, admins, everyone!)
const { data: subscriptions } = await supabase
  .from("push_subscriptions")
  .select("*"); // ❌ No filter!
```

**This sent notifications to:**

- ✅ Admin users (correct)
- ❌ Client users (wrong!)
- ❌ Any other users (wrong!)

### Solution:

```javascript
// NEW CODE - Only gets admin subscriptions
const { data: subscriptions } = await supabase
  .from("push_subscriptions")
  .select("*")
  .in("user_id", adminUserIds); // ✅ Filter by admin user IDs!
```

**Now sends notifications to:**

- ✅ Admin users only (correct!)

## 📊 Step-by-Step Flow

### Step 1: Admin Registration (When Admin Logs In)

**File:** `care-capital-project/src/components/layouts/AdminLayout.tsx`

```typescript
// Admin logs in
useEffect(() => {
  // Register push notifications
  registerPushNotifications(user.id);
}, [userRole]);
```

**What happens:**

1. Admin logs in
2. Browser asks for notification permission
3. Service worker registered
4. Push subscription created
5. **Subscription sent to backend with user_id**

**Backend stores:**

```json
{
  "endpoint": "https://fcm.googleapis.com/...",
  "keys": { "p256dh": "...", "auth": "..." },
  "user_id": "admin-uuid-123",  ← Admin's user ID
  "created_at": "2025-01-18T10:00:00Z"
}
```

### Step 2: Payment Processed (Trigger)

**File:** `care-capital-project/src/pages/admin/ViewInvestment.tsx` (lines 972-1025)

```typescript
// After payment is processed
const remainingPayments = payments.filter((p) => p.status === "pending");

if (remainingPayments.length <= 4) {
  // Send admin notification
  await fetch("http://localhost:1001/send-admin-chrome-notification", {
    method: "POST",
    body: JSON.stringify({
      title: `⚠️ Last ${remainingCount} Payment(s) Remaining`,
      body: `Investment ${investmentCode} has only ${remainingCount} payment(s) remaining.`,
      investmentCode: investment.investment_code,
      investmentId: investment.id,
      remainingPayments: remainingCount,
    }),
  });
}
```

### Step 3: Backend Processing

**File:** `Backend/server.js` (lines 465-768)

#### 3.1 Get Admin Users

```javascript
// Get admin role
const { data: adminRole } = await supabase
  .from("roles")
  .select("id")
  .eq("name", "admin")
  .single();

// Get all admin users
const { data: adminUsers } = await supabase
  .from("users")
  .select("id, first_name, last_name")
  .eq("is_active", true)
  .eq("is_deleted", false)
  .eq("role_id", adminRole.id);

// Extract user IDs
const adminUserIds = adminUsers.map((admin) => admin.id.toString());
// Result: ["uuid-1", "uuid-2", "uuid-3"]
```

#### 3.2 Store Notification

```javascript
// Store in database
const notificationData = {
  title: notificationTitle,
  body: notificationBody,
  sent_to: adminUserIds,  // All admin user IDs
  notification_type: "investment_completion_alert",
  data: { investment_id, investment_code, ... }
};

// Insert into notifications table
await supabase.from("notifications").insert(notificationData);
```

#### 3.3 Get Admin Subscriptions (FIXED)

```javascript
// OLD (WRONG): Get ALL subscriptions
// const { data: subscriptions } = await supabase
//   .from("push_subscriptions")
//   .select("*");

// NEW (CORRECT): Get ONLY admin subscriptions
const { data: subscriptions } = await supabase
  .from("push_subscriptions")
  .select("*")
  .in("user_id", adminUserIds); // ← Filter by admin user IDs

// Result: Only subscriptions where user_id is in adminUserIds
```

#### 3.4 Send Push Notifications

```javascript
// For each admin subscription
for (const sub of subscriptions) {
  await webpush.sendNotification(sub, notificationPayload);
  // Sends to browser → Service Worker → Shows notification
}
```

### Step 4: Browser Receives Notification

**File:** `care-capital-project/public/sw.js`

```javascript
self.addEventListener("push", function (event) {
  const data = event.data.json();
  // Show notification
  self.registration.showNotification(data.title, {
    body: data.message,
    data: data.data, // Contains investment_id, etc.
  });
});
```

## ✅ Verification Steps

### 1. Check Admin Subscriptions

**In Backend, run:**

```bash
# Check all subscriptions
curl http://localhost:1001/api/subscriptions

# Should show subscriptions with user_id matching admin users
```

### 2. Check Admin Users

**In Supabase SQL Editor:**

```sql
-- Get admin user IDs
SELECT u.id, u.first_name, u.last_name
FROM users u
JOIN roles r ON u.role_id = r.id
WHERE r.name = 'admin'
  AND u.is_active = true
  AND u.is_deleted = false;
```

### 3. Check Push Subscriptions for Admins

**In Supabase SQL Editor:**

```sql
-- Get admin subscriptions
SELECT ps.id, ps.user_id, ps.endpoint, u.first_name, u.last_name
FROM push_subscriptions ps
JOIN users u ON ps.user_id = u.id
JOIN roles r ON u.role_id = r.id
WHERE r.name = 'admin'
  AND u.is_active = true;
```

### 4. Test Notification

1. Login as admin (registers push subscription)
2. Process a payment that leaves ≤4 payments
3. Check backend console for:
   ```
   🔍 Looking for push subscriptions for 3 admin users...
   📱 Found 2 admin push subscriptions
   📤 Sending push notifications to 2 admin subscription(s)...
   ✅ Sent successfully to user uuid-1
   ✅ Sent successfully to user uuid-2
   📱 Web Push Summary: 2 sent successfully, 0 failed
   ```

## 🐛 Troubleshooting

### Issue: No subscriptions found

**Check:**

- Admin users logged in and registered?
- `user_id` is set in `push_subscriptions` table?
- Query filters correctly?

### Issue: Notifications sent to wrong users

**Check:**

- Filter `.in("user_id", adminUserIds)` is working?
- `adminUserIds` contains correct admin user IDs?
- No client users in `adminUserIds`?

### Issue: Some admins not receiving

**Check:**

- Did they register for push notifications?
- Check `push_subscriptions` table for their `user_id`
- Check backend logs for errors

## 📝 Summary

**Before Fix:**

- ❌ Sent to ALL users (admins + clients + everyone)
- ❌ No filtering by user role

**After Fix:**

- ✅ Only sends to admin users
- ✅ Filters subscriptions by `user_id IN adminUserIds`
- ✅ Proper logging to track who receives notifications

**Key Points:**

1. Admin registers subscription with their `user_id`
2. Backend gets admin user IDs from database
3. Backend filters subscriptions by admin `user_id`
4. Only admin subscriptions receive notifications
