require("dotenv").config();
const { Stripe } = require("stripe");
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2026-03-25.dahlia" });

const express = require("express");
const app = express();

app.use(express.static("public"));
app.use(express.json());

// Click Cartel products.
// Website — $500 one-time December promo (then $895):
//   TEST: prod_VjrAOr4vdp5wv4 / price_1UiNRkDf6PybucEDbdJndcPm
//   LIVE: price_1UiPFtD1LpX1sxrIwojBOpDI (sent by Chris 2026-12-02 21:11 ET, as the remaining Website price)
// Care Plan — $29.99/mo:
//   TEST: prod_VjrA5YjkMSPZxX / price_1UiNRzDf6PybucED0u4fmzqZ
//   LIVE: price_1UiPR0D1LpX1sxrIXAuAZPPt (confirmed by Chris 2026-12-02 21:10 ET)
const PRICES = {
  website: process.env.PRICE_WEBSITE || "price_1UiPFtD1LpX1sxrIwojBOpDI",
  "care-plan": process.env.PRICE_CARE_PLAN || "price_1UiPR0D1LpX1sxrIXAuAZPPt",
};

app.post("/api/create-checkout-session", async (req, res) => {
  const product = req.body && req.body.product ? req.body.product : "website";
  if (!PRICES[product]) {
    return res.status(400).json({ error: "Unknown product. Use 'website' or 'care-plan'." });
  }

  // mode is sample_only in the Field Intents: payment for one-time, subscription for recurring.
  const mode = product === "care-plan" ? "subscription" : "payment";

  // Fixed by Checkout Studio (fixed_by_ui) — use exactly as configured.
  // integration_identifier "custom_embedded_web_0001" is a Studio identifier only,
  // not a Checkout Session API parameter, so it is not passed here.
  const sessionParams = {
    ui_mode: "form",
    mode,
    line_items: [{ price: PRICES[product], quantity: 1 }],
    billing_address_collection: "auto",
    phone_number_collection: { enabled: false },
    automatic_tax: { enabled: false },
    submit_type: "auto",
    name_collection: { individual: { enabled: true, optional: true } },
  };

  // Rule: only include payment_method_collection when mode is "subscription".
  if (mode === "subscription") {
    sessionParams.payment_method_collection = "always";
  }

  try {
    const session = await stripe.checkout.sessions.create(sessionParams);
    res.json({ client_secret: session.client_secret });
  } catch (err) {
    console.error("Checkout Session creation failed:", err.message);
    res.status(500).json({ error: "Failed to create checkout session." });
  }
});

app.post("/api/webhook", express.raw({ type: "application/json" }), (req, res) => {
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
  let event = req.body;

  if (endpointSecret) {
    const signature = req.headers["stripe-signature"];
    try {
      event = stripe.webhooks.constructEvent(req.body, signature, endpointSecret);
    } catch (err) {
      console.log("Webhook signature verification failed.", err.message);
      return res.sendStatus(400);
    }
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      console.log("Checkout completed:", session.id, "mode:", session.mode);
      // Fulfill the purchase here: grant access / start the website build,
      // and for subscriptions record session.subscription and session.customer.
      // Persist customer_id / subscription_id against your order record.
      break;
    }
    default:
      console.log("Unhandled event type:", event.type);
  }

  res.sendStatus(200);
});

const PORT = process.env.PORT || 4242;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
