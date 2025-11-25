const express = require("express");
const cors = require("cors");
const admin = require("firebase-admin");
const { createClient } = require("@supabase/supabase-js");
const webpush = require("web-push");
const path = require("path");
const fs = require("fs");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 1000;

// Middleware
app.use(cors());
app.use(express.json());

// Serve static files from public directory
app.use(express.static("public"));

// Test endpoint
app.get("/test", (req, res) => {
  res.json({ message: "FCM Server is running!" });
});

// Initialize Firebase Admin
const serviceAccount = {
  type: "service_account",
  project_id: "carecaptial",
  private_key_id: process.env.FIREBASE_PRIVATE_KEY_ID,
  private_key: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  client_email: process.env.FIREBASE_CLIENT_EMAIL,
  client_id: process.env.FIREBASE_CLIENT_ID,
  auth_uri: "https://accounts.google.com/o/oauth2/auth",
  token_uri: "https://oauth2.googleapis.com/token",
  auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
  client_x509_cert_url: `https://www.googleapis.com/robot/v1/metadata/x509/${process.env.FIREBASE_CLIENT_EMAIL}`,
};

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  projectId: "carecaptial",
});

// Initialize Supabase
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

// VAPID keys configuration
let VAPID_KEYS = {
  publicKey: process.env.VAPID_PUBLIC_KEY || "",
  privateKey: process.env.VAPID_PRIVATE_KEY || "",
};

// Try to load VAPID keys from file, or generate new ones
const VAPID_KEYS_FILE = path.join(__dirname, "vapid-keys.json");

if (fs.existsSync(VAPID_KEYS_FILE)) {
  try {
    const fileKeys = JSON.parse(fs.readFileSync(VAPID_KEYS_FILE, "utf8"));
    if (fileKeys.publicKey && fileKeys.privateKey) {
      VAPID_KEYS = fileKeys;
      console.log("✅ Loaded existing VAPID keys from file");
    } else {
      generateVAPIDKeys();
    }
  } catch (error) {
    console.log("⚠️ Error loading VAPID keys, generating new ones...");
    generateVAPIDKeys();
  }
} else {
  // Check if keys are in environment variables
  if (!VAPID_KEYS.publicKey || !VAPID_KEYS.privateKey) {
    console.log("📝 Generating new VAPID keys...");
    generateVAPIDKeys();
  } else {
    console.log("✅ Using VAPID keys from environment variables");
  }
}

function generateVAPIDKeys() {
  try {
    VAPID_KEYS = webpush.generateVAPIDKeys();
    fs.writeFileSync(VAPID_KEYS_FILE, JSON.stringify(VAPID_KEYS, null, 2));
    console.log("✅ VAPID keys generated and saved to vapid-keys.json");
    console.log(`📋 Public Key: ${VAPID_KEYS.publicKey.substring(0, 50)}...`);
  } catch (error) {
    console.error("❌ Error generating VAPID keys:", error.message);
    process.exit(1);
  }
}

// Configure web-push
if (VAPID_KEYS.publicKey && VAPID_KEYS.privateKey) {
  webpush.setVapidDetails(
    process.env.VAPID_EMAIL || "mailto:admin@carecapital.com",
    VAPID_KEYS.publicKey,
    VAPID_KEYS.privateKey
  );
  console.log("✅ Web Push configured with VAPID keys");
}

// JWT verification middleware
const verifyToken = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({ error: "Authorization token required" });
    }

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(token);

    if (error || !user) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ error: "Token verification failed" });
  }
};

// Send FCM notification endpoint
app.post("/send-notification", async (req, res) => {
  try {
    const { title, body } = req.body;

    // Get client users from database
    const { data: users } = await supabase
      .from("users")
      .select("id, roles!inner(name)")
      .eq("roles.name", "client")
      .eq("is_active", true)
      .eq("is_deleted", false);

    if (!users || users.length === 0) {
      return res.status(400).json({ error: "No clients found" });
    }

    const userIds = users.map((u) => u.id);

    // Get FCM tokens from database
    const { data: tokenData } = await supabase
      .from("fcm_tokens")
      .select("token")
      .in("user_id", userIds)
      .neq("device_type", "server");

    if (!tokenData || tokenData.length === 0) {
      return res.status(400).json({ error: "No FCM tokens found" });
    }

    const tokens = tokenData.map((t) => t.token);

    const message = {
      notification: {
        title,
        body,
      },
      data: {
        type: "admin_broadcast",
      },
      android: {
        notification: {
          icon: "ic_notification",
          color: "#1976D2",
        },
      },
      apns: {
        payload: {
          aps: {
            badge: 1,
          },
        },
        fcm_options: {
          image:
            "https://bwdakkytyiekkddcpaey.supabase.co/storage/v1/object/public/company-assets/logos/logo-1757479625367.png",
        },
      },
    };

    const results = [];

    for (const token of tokens) {
      try {
        const response = await admin.messaging().send({
          ...message,
          token,
        });
        results.push({ token, success: true, messageId: response });
      } catch (error) {
        results.push({ token, success: false, error: error.message });
      }
    }

    const successCount = results.filter((r) => r.success).length;

    res.json({
      success: true,
      results,
      sent_to: successCount,
      total: tokens.length,
    });
  } catch (error) {
    console.error("Error sending notification:", error);
    res.status(500).json({ error: error.message });
  }
});

// Send interactive payment notification to specific client
app.post("/send-payment-notification", async (req, res) => {
  try {
    const { clientId, title, body, investmentCode, paymentId, amount } =
      req.body;
    console.log("Payment notification request:", {
      clientId,
      title,
      body,
      investmentCode,
      paymentId,
      amount,
    });

    // Just return success - no FCM operations
    res.json({
      success: true,
      message: "Client notification processed successfully",
      clientId,
      title,
      body,
      investmentCode,
      paymentId,
      amount,
    });
  } catch (error) {
    console.error("Error sending payment notification:", error);
    res.status(500).json({ error: error.message });
  }
});

// Handle payment confirmation response from client
app.post("/payment-confirmation-response", verifyToken, async (req, res) => {
  try {
    const { paymentId, action, investmentCode } = req.body;
    console.log("Payment confirmation response:", {
      paymentId,
      action,
      investmentCode,
    });

    if (!paymentId || !action) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    // First check if payment exists and has notification_id
    const { data: paymentData, error: paymentError } = await supabase
      .from("investment_payments")
      .select(
        "id, notification_id, client_confirmation, investments!inner(clients!inner(user_id))"
      )
      .eq("id", paymentId)
      .single();

    if (paymentError) {
      console.error("Payment not found:", paymentError);
      return res.status(404).json({ error: "Payment not found" });
    }

    // Check if payment has notification_id (was sent via notification)
    if (!paymentData.notification_id) {
      return res.status(403).json({
        error: "Payment confirmation not allowed - no notification sent",
      });
    }

    // Verify user owns this payment
    if (paymentData.investments.clients.user_id !== req.user.id) {
      return res
        .status(403)
        .json({ error: "Unauthorized - payment does not belong to this user" });
    }

    // Check if already confirmed/disputed
    if (paymentData.client_confirmation) {
      return res.status(400).json({
        error: `Payment already ${paymentData.client_confirmation}`,
        current_status: paymentData.client_confirmation,
      });
    }

    // Update payment confirmation status in database
    const confirmationStatus =
      action === "confirm_payment" ? "confirmed" : "disputed";

    const { error: updateError } = await supabase
      .from("investment_payments")
      .update({
        client_confirmation: confirmationStatus,
        client_confirmed_at: new Date().toISOString(),
      })
      .eq("id", paymentId);

    if (updateError) {
      console.error("Failed to update payment confirmation:", updateError);
      return res.status(500).json({ error: "Failed to update payment status" });
    }

    // Store the response in notifications table
    const { error: notificationError } = await supabase
      .from("notifications")
      .insert({
        title:
          action === "confirm_payment"
            ? "Payment Confirmed"
            : "Payment Disputed",
        body: `Client ${
          action === "confirm_payment" ? "confirmed" : "disputed"
        } payment for ${investmentCode}`,
        data: {
          type: "payment_response",
          payment_id: paymentId,
          action: action,
          investment_code: investmentCode,
        },
        sent_to: ["admin"],
        notification_type: "payment_response",
      });

    if (notificationError) {
      console.error("Failed to store notification:", notificationError);
    }

    res.json({
      success: true,
      message: `Payment ${confirmationStatus} successfully`,
      confirmation_status: confirmationStatus,
    });
  } catch (error) {
    console.error("Error handling payment confirmation:", error);
    res.status(500).json({ error: error.message });
  }
});

// Get VAPID public key endpoint
app.get("/api/vapid-public-key", (req, res) => {
  res.json({ publicKey: VAPID_KEYS.publicKey });
});

// Endpoint to register push subscription
app.post("/api/subscribe", async (req, res) => {
  try {
    const subscription = req.body;
    const userId = req.body.userId; // Optional: user ID to associate subscription

    console.log("📥 Received subscription request:", {
      hasEndpoint: !!subscription?.endpoint,
      userId: userId || "not provided",
      endpointPreview: subscription?.endpoint?.substring(0, 50) || "none",
    });

    if (!subscription || !subscription.endpoint) {
      console.error("❌ Invalid subscription object - missing endpoint");
      return res.status(400).json({
        error: "Invalid subscription object",
        success: false,
      });
    }

    // Store subscription in database
    const subscriptionData = {
      endpoint: subscription.endpoint,
      keys: subscription.keys,
      user_id: userId || null,
      device_info: subscription.device_info || null,
      created_at: new Date().toISOString(),
    };

    console.log("💾 Attempting to store subscription:", {
      endpoint: subscription.endpoint.substring(0, 50) + "...",
      user_id: userId || "null",
      hasKeys: !!subscription.keys,
    });

    // Check if subscription already exists
    const { data: existing, error: checkError } = await supabase
      .from("push_subscriptions")
      .select("id, user_id")
      .eq("endpoint", subscription.endpoint)
      .single();

    if (checkError && checkError.code !== "PGRST116") {
      console.error("❌ Error checking existing subscription:", checkError);
    }

    if (existing) {
      // Update existing subscription
      console.log(`🔄 Updating existing subscription (ID: ${existing.id})`);
      const { error: updateError } = await supabase
        .from("push_subscriptions")
        .update(subscriptionData)
        .eq("endpoint", subscription.endpoint);

      if (updateError) {
        console.error("❌ Error updating subscription:", updateError);
        throw updateError;
      }

      console.log(
        `✅ Subscription updated: ${subscription.endpoint.substring(
          0,
          50
        )}... (User: ${userId || "none"})`
      );
    } else {
      // Insert new subscription
      console.log("➕ Inserting new subscription...");
      const { data: insertedData, error: insertError } = await supabase
        .from("push_subscriptions")
        .insert(subscriptionData)
        .select();

      if (insertError) {
        console.error("❌ Error inserting subscription:", insertError);
        console.error("Error details:", {
          message: insertError.message,
          code: insertError.code,
          details: insertError.details,
          hint: insertError.hint,
        });
        throw insertError;
      }

      console.log(
        `✅ New subscription registered: ${subscription.endpoint.substring(
          0,
          50
        )}... (User: ${userId || "none"})`
      );
      console.log("📝 Inserted subscription ID:", insertedData?.[0]?.id);
    }

    // Get total subscriptions count
    const { count } = await supabase
      .from("push_subscriptions")
      .select("*", { count: "exact", head: true });

    console.log(`📊 Total subscriptions: ${count || 0}`);

    res.json({
      success: true,
      message: "Subscription registered",
      subscriptionId: subscription.endpoint,
      totalSubscriptions: count || 0,
    });
  } catch (error) {
    console.error("Error registering subscription:", error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// Endpoint to unsubscribe
app.post("/api/unsubscribe", async (req, res) => {
  try {
    const { endpoint } = req.body;

    if (!endpoint) {
      return res.status(400).json({
        success: false,
        error: "Endpoint is required",
      });
    }

    const { error } = await supabase
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint);

    if (error) throw error;

    console.log(`❌ Subscription removed: ${endpoint.substring(0, 50)}...`);
    res.json({ success: true, message: "Unsubscribed" });
  } catch (error) {
    console.error("Error unsubscribing:", error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// Send Chrome notification to all admins
app.post("/send-admin-chrome-notification", async (req, res) => {
  try {
    const {
      title,
      body,
      investmentCode,
      clientName,
      remainingPayments,
      notificationType,
      investmentId,
    } = req.body;

    console.log("Admin notification request:", {
      title,
      body,
      investmentCode,
      clientName,
      remainingPayments,
      notificationType,
      investmentId,
    });

    // Get admin role ID first
    const { data: adminRole, error: roleError } = await supabase
      .from("roles")
      .select("id")
      .eq("name", "admin")
      .single();

    if (roleError || !adminRole) {
      console.error("Failed to fetch admin role:", roleError);
      return res.status(500).json({ error: "Failed to fetch admin role" });
    }

    // Get all admin user IDs
    const { data: adminUsers, error: adminError } = await supabase
      .from("users")
      .select("id, first_name, last_name")
      .eq("is_active", true)
      .eq("is_deleted", false)
      .eq("role_id", adminRole.id);

    if (adminError) {
      console.error("Failed to fetch admin users:", adminError);
      return res.status(500).json({ error: "Failed to fetch admin users" });
    }

    if (!adminUsers || adminUsers.length === 0) {
      return res.status(400).json({ error: "No admin users found" });
    }

    const adminUserIds = adminUsers.map((admin) => admin.id.toString());

    // Prepare notification data
    const notificationTitle =
      title ||
      `Investment ${investmentCode || "N/A"} - Last ${
        remainingPayments || 0
      } Payments Remaining`;
    const notificationBody =
      body ||
      `Only ${remainingPayments || 0} payment(s) remaining for ${
        clientName || investmentCode || "an investment"
      }. Investment will complete soon!`;

    console.log("Attempting to insert notification:", {
      title: notificationTitle,
      body: notificationBody,
      sent_to: adminUserIds,
      admin_count: adminUserIds.length,
    });

    // Verify Supabase connection
    const { data: testData, error: testError } = await supabase
      .from("notifications")
      .select("id")
      .limit(1);

    if (testError) {
      console.error("Supabase connection test failed:", testError);
      return res.status(500).json({
        error: "Database connection issue",
        details: testError.message,
      });
    }

    // Store notification in database for all admins
    // Note: Using service role key should bypass RLS
    const notificationData = {
      title: notificationTitle,
      body: notificationBody,
      data: {
        type: notificationType || "investment_completion_alert",
        investment_code: investmentCode || null,
        investment_id: investmentId || null,
        client_name: clientName || null,
        remaining_payments: remainingPayments || 0,
      },
      sent_to: adminUserIds.length > 0 ? adminUserIds : [],
      notification_type: notificationType || "investment_completion_alert",
    };

    console.log(
      "Inserting notification with data:",
      JSON.stringify(notificationData, null, 2)
    );

    // Try using the database function first (bypasses RLS)
    let notificationId = null;
    let notificationError = null;

    try {
      const { data: functionResult, error: functionError } = await supabase.rpc(
        "insert_admin_notification",
        {
          p_title: notificationTitle,
          p_body: notificationBody,
          p_data: notificationData.data,
          p_sent_to: notificationData.sent_to,
          p_notification_type: notificationData.notification_type,
        }
      );

      if (!functionError && functionResult) {
        notificationId = functionResult;
        console.log("Notification inserted via function:", notificationId);
      } else {
        notificationError = functionError;
        console.log("Function not available, trying direct insert");
      }
    } catch (functionErr) {
      console.log(
        "Function call failed, trying direct insert:",
        functionErr.message
      );
      notificationError = functionErr;
    }

    // If function doesn't exist or failed, try direct insert
    if (!notificationId) {
      const { data: notification, error: directError } = await supabase
        .from("notifications")
        .insert(notificationData)
        .select()
        .single();

      if (directError) {
        console.error(
          "Failed to store notification - Full error:",
          JSON.stringify(directError, null, 2)
        );
        console.error("Error details:", {
          message: directError.message,
          details: directError.details,
          hint: directError.hint,
          code: directError.code,
        });

        // Try without single() to see if that helps
        const { data: notificationRetry, error: retryError } = await supabase
          .from("notifications")
          .insert(notificationData)
          .select();

        if (retryError) {
          console.error(
            "Retry also failed:",
            JSON.stringify(retryError, null, 2)
          );
          return res.status(500).json({
            error: "Failed to store notification",
            details: directError.message,
            code: directError.code,
            hint: "Please run the migration: 20250104000000_allow_service_role_notifications.sql or 20250104000001_create_notification_function.sql",
          });
        }

        // If retry succeeded, use that data
        if (notificationRetry && notificationRetry.length > 0) {
          notificationId = notificationRetry[0].id;
        } else {
          return res.status(500).json({
            error: "Failed to store notification",
            details: directError.message,
            code: directError.code,
            hint: "Please run the migration: 20250104000000_allow_service_role_notifications.sql or 20250104000001_create_notification_function.sql",
          });
        }
      } else {
        notificationId = notification?.id;
      }
    }

    if (!notificationId) {
      console.error("Notification insert returned no ID");
      return res.status(500).json({
        error: "Failed to store notification",
        details: "Insert operation did not return notification ID",
        hint: "Please run the migration: 20250104000000_allow_service_role_notifications.sql or 20250104000001_create_notification_function.sql",
      });
    }

    // Send Web Push notifications to all admin subscriptions
    let webPushSent = 0;
    let webPushFailed = 0;
    const webPushErrors = [];

    try {
      // Get push subscriptions ONLY for admin users
      // Filter by user_id that matches admin user IDs
      console.log(
        `🔍 Looking for push subscriptions for ${adminUserIds.length} admin users...`
      );

      const { data: subscriptions, error: subsError } = await supabase
        .from("push_subscriptions")
        .select("*")
        .in("user_id", adminUserIds);

      if (subsError) {
        console.error("❌ Error fetching admin subscriptions:", subsError);
      }

      console.log(
        `📱 Found ${subscriptions?.length || 0} admin push subscriptions`
      );

      if (!subsError && subscriptions && subscriptions.length > 0) {
        // Prepare notification payload
        // Use notification_id as tag to ensure uniqueness and prevent duplicates
        const notificationTag = notificationId
          ? `notification-${notificationId}`
          : `investment-${investmentId || "alert"}`;

        const notificationPayload = JSON.stringify({
          title: notificationTitle,
          message: notificationBody,
          icon: process.env.NOTIFICATION_ICON || "/icon.png",
          badge: process.env.NOTIFICATION_BADGE || "/badge.png",
          tag: notificationTag, // Unique tag based on notification_id
          requireInteraction: remainingPayments <= 3,
          timestamp: new Date().toISOString(),
          data: {
            type: notificationType || "investment_completion_alert",
            investment_code: investmentCode,
            investment_id: investmentId,
            client_name: clientName,
            remaining_payments: remainingPayments,
            notification_id: notificationId, // Include notification_id for unique tagging
          },
        });

        // Send to all admin subscriptions
        console.log(
          `📤 Sending push notifications to ${subscriptions.length} admin subscription(s)...`
        );

        const sendPromises = subscriptions.map(async (sub) => {
          try {
            const subscription = {
              endpoint: sub.endpoint,
              keys: sub.keys,
            };

            console.log(`📨 Sending to subscription for user: ${sub.user_id}`);
            await webpush.sendNotification(subscription, notificationPayload);
            webPushSent++;
            console.log(`✅ Sent successfully to user ${sub.user_id}`);
            return {
              success: true,
              subscription: sub.endpoint,
              user_id: sub.user_id,
            };
          } catch (error) {
            webPushFailed++;
            const errorMsg = error.message || "Unknown error";
            webPushErrors.push({ subscription: sub.endpoint, error: errorMsg });

            // Remove invalid subscriptions
            if (error.statusCode === 410 || error.statusCode === 404) {
              await supabase
                .from("push_subscriptions")
                .delete()
                .eq("endpoint", sub.endpoint);
              console.log(
                `🗑️ Removed invalid subscription: ${sub.endpoint.substring(
                  0,
                  50
                )}...`
              );
            }

            console.error(
              `❌ Failed to send to user ${sub.user_id}:`,
              errorMsg
            );
            return {
              success: false,
              subscription: sub.endpoint,
              user_id: sub.user_id,
              error: errorMsg,
            };
          }
        });

        await Promise.all(sendPromises);
        console.log(
          `📱 Web Push Summary: ${webPushSent} sent successfully, ${webPushFailed} failed`
        );
        console.log(
          `👥 Admin users: ${adminUserIds.length}, Subscriptions found: ${subscriptions.length}`
        );

        // Log which admins received notifications
        if (subscriptions.length > 0) {
          console.log(`\n📋 Admin Notification Distribution:`);
          subscriptions.forEach((sub, index) => {
            const admin = adminUsers.find((u) => u.id === sub.user_id);
            const adminName = admin
              ? `${admin.first_name} ${admin.last_name}`
              : `User ${sub.user_id.substring(0, 8)}...`;
            console.log(`   ${index + 1}. ${adminName} (${sub.user_id})`);
          });
        }

        // Warn if some admins don't have subscriptions
        if (subscriptions.length < adminUserIds.length) {
          const missingCount = adminUserIds.length - subscriptions.length;
          const subscribedUserIds = subscriptions.map((s) => s.user_id);
          const missingAdmins = adminUsers.filter(
            (u) => !subscribedUserIds.includes(u.id)
          );

          console.log(
            `\n⚠️ Warning: ${missingCount} admin(s) don't have push subscriptions:`
          );
          missingAdmins.forEach((admin) => {
            console.log(`   - ${admin.first_name} ${admin.last_name}`);
          });
          console.log(
            `   💡 They need to login and register for push notifications.`
          );
        }
      } else {
        console.log(
          `⚠️ No push subscriptions found for ${adminUserIds.length} admin user(s)`
        );
        console.log(
          `💡 Admins need to register for push notifications by logging in`
        );
      }
    } catch (webPushError) {
      console.error("Error sending Web Push notifications:", webPushError);
      // Don't fail the entire request if Web Push fails
    }

    res.json({
      success: true,
      message: "Admin notification processed successfully",
      notification_id: notificationId,
      sent_to: adminUserIds.length,
      web_push_sent: webPushSent,
      web_push_failed: webPushFailed,
      title: notificationTitle,
      body: notificationBody,
      investmentCode,
      clientName,
      remainingPayments,
      ...(webPushErrors.length > 0 && { web_push_errors: webPushErrors }),
    });
  } catch (error) {
    console.error("Error sending admin Chrome notification:", error);
    res.status(500).json({ error: error.message });
  }
});

// Get user notifications with payment status
app.get("/user-notifications/:userId", verifyToken, async (req, res) => {
  try {
    const { userId } = req.params;
    const { page = 1, limit = 20 } = req.query;

    if (!userId) {
      return res.status(400).json({ error: "User ID is required" });
    }

    if (userId !== req.user.id) {
      return res.status(403).json({ error: "Access denied" });
    }

    const offset = (page - 1) * limit;

    // Get notifications for the user
    const { data: notifications, error: notificationsError } = await supabase
      .from("notifications")
      .select("*")
      .contains("sent_to", [userId])
      .order("created_by", { ascending: false })
      .range(offset, offset + limit - 1);

    if (notificationsError) {
      console.error("Failed to fetch notifications:", notificationsError);
      return res.status(500).json({ error: "Failed to fetch notifications" });
    }

    // Get payment notifications with their confirmation status
    const paymentNotifications = notifications.filter(
      (n) => n.notification_type === "payment_notification"
    );
    const notificationIds = paymentNotifications.map((n) => n.id);

    let paymentsData = [];
    if (notificationIds.length > 0) {
      const { data: payments, error: paymentsError } = await supabase
        .from("investment_payments")
        .select(
          `
          id,
          notification_id,
          client_confirmation,
          client_confirmed_at,
          amount,
          month_number,
          investments!inner(investment_code, clients!inner(user_id))
        `
        )
        .in("notification_id", notificationIds)
        .eq("investments.clients.user_id", userId);

      if (!paymentsError) {
        paymentsData = payments || [];
      }
    }

    // Combine notifications with payment data
    const enrichedNotifications = notifications.map((notification) => {
      const paymentData = paymentsData.find(
        (p) => p.notification_id === notification.id
      );

      return {
        ...notification,
        payment_id: paymentData?.id || null,
        payment_data: paymentData
          ? {
              payment_id: paymentData.id,
              investment_code: paymentData.investments.investment_code,
              amount: paymentData.amount,
              month_number: paymentData.month_number,
              client_confirmation: paymentData.client_confirmation,
              client_confirmed_at: paymentData.client_confirmed_at,
              can_confirm: paymentData.client_confirmation === null,
            }
          : null,
      };
    });

    res.json({
      success: true,
      notifications: enrichedNotifications,
      page: parseInt(page),
      limit: parseInt(limit),
      total: notifications.length,
    });
  } catch (error) {
    console.error("Error fetching user notifications:", error);
    res.status(500).json({ error: error.message });
  }
});

// Health check endpoint
app.get("/api/health", async (req, res) => {
  try {
    const { count } = await supabase
      .from("push_subscriptions")
      .select("*", { count: "exact", head: true });

    res.json({
      status: "ok",
      totalSubscriptions: count || 0,
      vapidPublicKey: VAPID_KEYS.publicKey ? "Configured" : "Not configured",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      error: error.message,
    });
  }
});

// List all subscriptions (for debugging)
app.get("/api/subscriptions", async (req, res) => {
  try {
    const { data: subscriptions, error } = await supabase
      .from("push_subscriptions")
      .select("id, endpoint, user_id, created_at");

    if (error) throw error;

    const subs = (subscriptions || []).map((sub) => ({
      id: sub.id,
      endpoint: sub.endpoint.substring(0, 50) + "...",
      fullEndpoint: sub.endpoint,
      user_id: sub.user_id,
      created_at: sub.created_at,
    }));

    res.json({
      total: subscriptions?.length || 0,
      subscriptions: subs,
    });
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.listen(PORT, () => {
  console.log(`\n🚀 FCM Server running on port ${PORT}`);
  console.log(`📡 Test endpoint: http://localhost:${PORT}/test`);
  console.log(
    `📱 VAPID Public Key: ${VAPID_KEYS.publicKey.substring(0, 50)}...`
  );
  console.log(`\n📋 API Endpoints:`);
  console.log(`   GET  /api/vapid-public-key - Get VAPID public key`);
  console.log(`   POST /api/subscribe - Register push subscription`);
  console.log(`   POST /api/unsubscribe - Unregister push subscription`);
  console.log(`   GET  /api/health - Health check`);
  console.log(`   GET  /api/subscriptions - List all subscriptions`);
  console.log(`   POST /send-notification - Send FCM notification`);
  console.log(`   POST /send-payment-notification - Send payment notification`);
  console.log(
    `   POST /send-admin-chrome-notification - Send admin Chrome notification`
  );
  console.log(`   POST /payment-confirmation-response - Payment confirmation`);
  console.log(`   GET  /user-notifications/:userId - Get user notifications`);
  console.log();
});
