# How to Verify All Admins Receive Notifications

## 🔍 Step-by-Step Verification Guide

### Step 1: Check Admin Users in Database

**Run this SQL query in Supabase SQL Editor:**

```sql
-- Get all admin users
SELECT
    u.id,
    u.first_name,
    u.last_name,
    u.email,
    u.is_active,
    u.is_deleted,
    r.name as role_name
FROM users u
JOIN roles r ON u.role_id = r.id
WHERE r.name = 'admin'
  AND u.is_active = true
  AND u.is_deleted = false
ORDER BY u.first_name;
```

**Expected Result:**

- List of all active admin users
- Note down the `id` (UUID) of each admin

### Step 2: Check Push Subscriptions for Admins

**Run this SQL query:**

```sql
-- Get push subscriptions for admin users
SELECT
    ps.id,
    ps.user_id,
    ps.endpoint,
    ps.created_at,
    u.first_name,
    u.last_name,
    u.email,
    r.name as role_name
FROM push_subscriptions ps
JOIN users u ON ps.user_id = u.id
JOIN roles r ON u.role_id = r.id
WHERE r.name = 'admin'
  AND u.is_active = true
  AND u.is_deleted = false
ORDER BY u.first_name;
```

**Expected Result:**

- List of all admin users who have registered for push notifications
- Each admin should have at least one subscription (one per device/browser)

**⚠️ If an admin is missing:**

- They haven't logged in yet, OR
- They denied notification permission, OR
- Their subscription failed to register

### Step 3: Check Backend Logs When Notification is Sent

**When a notification is triggered, check your backend console for:**

```
🔍 Looking for push subscriptions for 3 admin users...
📱 Found 2 admin push subscriptions
📤 Sending push notifications to 2 admin subscription(s)...
📨 Sending to subscription for user: [admin-uuid-1]
✅ Sent successfully to user [admin-uuid-1]
📨 Sending to subscription for user: [admin-uuid-2]
✅ Sent successfully to user [admin-uuid-2]
📱 Web Push Summary: 2 sent successfully, 0 failed
👥 Admin users: 3, Subscriptions found: 2
```

**What to check:**

- `Admin users: X` - Total number of admin users
- `Subscriptions found: Y` - Number of admin subscriptions
- `Sent successfully: Z` - Number of notifications sent

**If numbers don't match:**

- Some admins haven't registered for push notifications
- Check Step 2 to see which admins are missing subscriptions

### Step 4: Test Notification Endpoint Manually

**Create a test script or use Postman/curl:**

```bash
curl -X POST http://localhost:1001/send-admin-chrome-notification \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Test Notification",
    "body": "Testing if all admins receive notifications",
    "investmentCode": "TEST-001",
    "investmentId": "test-uuid",
    "remainingPayments": 3,
    "notificationType": "test"
  }'
```

**Check the response:**

```json
{
  "success": true,
  "sent_to": 3, // Number of admin user IDs
  "web_push_sent": 2, // Number of subscriptions that received push
  "web_push_failed": 0, // Number of failed sends
  "title": "Test Notification",
  "body": "Testing if all admins receive notifications"
}
```

### Step 5: Check Notification Table

**Run this SQL query after sending a notification:**

```sql
-- Get recent notifications sent to admins
SELECT
    n.id,
    n.title,
    n.body,
    n.sent_to,
    n.created_at,
    array_length(n.sent_to, 1) as admin_count
FROM notifications n
WHERE n.notification_type = 'investment_completion_alert'
  OR n.title LIKE '%Payment%'
ORDER BY n.created_at DESC
LIMIT 10;
```

**Check:**

- `sent_to` - Should contain array of all admin user IDs
- `admin_count` - Should match number of admin users

### Step 6: Verify Each Admin Receives Notification

**For each admin user:**

1. **Have them login** to the system
2. **Check browser console** for:
   ```
   ✅ Push notifications registered successfully!
   ```
3. **Check database** - Their `user_id` should appear in `push_subscriptions` table
4. **Trigger a test notification**
5. **Verify they receive it** on their device

## 📊 Complete Verification Checklist

### Database Checks

- [ ] **Admin Users Count:**

  ```sql
  SELECT COUNT(*) FROM users u
  JOIN roles r ON u.role_id = r.id
  WHERE r.name = 'admin' AND u.is_active = true AND u.is_deleted = false;
  ```

- [ ] **Admin Subscriptions Count:**

  ```sql
  SELECT COUNT(*) FROM push_subscriptions ps
  JOIN users u ON ps.user_id = u.id
  JOIN roles r ON u.role_id = r.id
  WHERE r.name = 'admin' AND u.is_active = true;
  ```

- [ ] **Compare:** Admin users count should match or be close to subscriptions count

### Backend Logs Check

When notification is sent, verify:

- [ ] `Admin users: X` matches actual admin count
- [ ] `Subscriptions found: Y` matches subscription count
- [ ] `Sent successfully: Z` matches subscription count
- [ ] `Failed: 0` (or identify which failed)

### Frontend Check

For each admin:

- [ ] Login successful
- [ ] Browser console shows: `✅ Push notifications registered successfully!`
- [ ] Notification permission is "granted"
- [ ] Service worker is registered (DevTools → Application → Service Workers)
- [ ] Subscription exists in database with their `user_id`

## 🔧 Troubleshooting

### Issue: Admin count doesn't match subscription count

**Possible causes:**

1. Some admins haven't logged in yet
2. Some admins denied notification permission
3. Registration failed for some admins

**Solution:**

- Have all admins login
- Check browser console for errors
- Verify notification permission is granted

### Issue: Notifications sent but not received

**Check:**

1. Service worker is active
2. Browser notification permission is granted
3. Windows notification settings allow browser notifications
4. Backend logs show "Sent successfully"

### Issue: Some admins receive, others don't

**Check:**

1. Which admins have subscriptions in database
2. Which admins' subscriptions are being sent to (backend logs)
3. Compare the two lists to find missing admins

## 📝 Quick Test Script

**Create a file `test-notifications.js` in Backend folder:**

```javascript
const { createClient } = require("@supabase/supabase-js");
require("dotenv").config();

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

async function checkAdminNotifications() {
  console.log("🔍 Checking admin notification setup...\n");

  // Get admin users
  const { data: adminRole } = await supabase
    .from("roles")
    .select("id")
    .eq("name", "admin")
    .single();

  const { data: adminUsers } = await supabase
    .from("users")
    .select("id, first_name, last_name, email")
    .eq("role_id", adminRole.id)
    .eq("is_active", true)
    .eq("is_deleted", false);

  console.log(`👥 Total Admin Users: ${adminUsers.length}`);
  adminUsers.forEach((admin) => {
    console.log(`   - ${admin.first_name} ${admin.last_name} (${admin.id})`);
  });

  // Get admin subscriptions
  const adminUserIds = adminUsers.map((u) => u.id);
  const { data: subscriptions } = await supabase
    .from("push_subscriptions")
    .select("user_id, endpoint")
    .in("user_id", adminUserIds);

  console.log(`\n📱 Admin Push Subscriptions: ${subscriptions.length}`);
  subscriptions.forEach((sub) => {
    const admin = adminUsers.find((u) => u.id === sub.user_id);
    console.log(
      `   - ${admin?.first_name} ${admin?.last_name}: ${sub.endpoint.substring(
        0,
        50
      )}...`
    );
  });

  // Find missing subscriptions
  const subscribedUserIds = subscriptions.map((s) => s.user_id);
  const missingAdmins = adminUsers.filter(
    (u) => !subscribedUserIds.includes(u.id)
  );

  if (missingAdmins.length > 0) {
    console.log(`\n⚠️ Admins without subscriptions (${missingAdmins.length}):`);
    missingAdmins.forEach((admin) => {
      console.log(
        `   - ${admin.first_name} ${admin.last_name} (${admin.email})`
      );
    });
  } else {
    console.log(`\n✅ All admins have push subscriptions!`);
  }

  console.log(`\n📊 Summary:`);
  console.log(`   Admin Users: ${adminUsers.length}`);
  console.log(`   Subscriptions: ${subscriptions.length}`);
  console.log(
    `   Coverage: ${((subscriptions.length / adminUsers.length) * 100).toFixed(
      1
    )}%`
  );
}

checkAdminNotifications().catch(console.error);
```

**Run it:**

```bash
cd Backend
node test-notifications.js
```

## ✅ Expected Results

**Perfect scenario:**

- Admin users: 3
- Subscriptions: 3 (or more if admins have multiple devices)
- Coverage: 100%
- All notifications sent successfully

**Acceptable scenario:**

- Admin users: 3
- Subscriptions: 2
- Coverage: 66.7%
- Missing admins need to login and register

## 🎯 Summary

To verify all admins receive notifications:

1. **Check database** - Count admin users vs subscriptions
2. **Check backend logs** - See how many notifications were sent
3. **Test manually** - Send test notification and verify response
4. **Check each admin** - Ensure they're registered and receiving

The key is comparing:

- **Admin users count** (from users table)
- **Subscriptions count** (from push_subscriptions table)
- **Notifications sent count** (from backend logs)

All three should match (or subscriptions should be >= admin users if admins have multiple devices).
