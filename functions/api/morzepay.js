
export async function onRequestPost({ request, env }) {
  try {
    // Check required server secrets
    if (
      !env.SUPABASE_URL ||
      !env.SUPABASE_ANON_KEY ||
      !env.SUPABASE_SERVICE_ROLE_KEY ||
      !env.MORZEPAY_SECRET_KEY ||
      !env.MORZEPAY_WALLET_ID
    ) {
      return Response.json(
        { success: false, message: "Payment configuration is incomplete." },
        { status: 500 }
      );
    }

    // Verify logged-in user
    const auth = request.headers.get("Authorization");

    if (!auth || !auth.startsWith("Bearer ")) {
      return Response.json(
        { success: false, message: "Please log in first." },
        { status: 401 }
      );
    }

    const userResponse = await fetch(
      `${env.SUPABASE_URL}/auth/v1/user`,
      {
        headers: {
          apikey: env.SUPABASE_ANON_KEY,
          Authorization: auth
        }
      }
    );

    if (!userResponse.ok) {
      return Response.json(
        { success: false, message: "Invalid login session." },
        { status: 401 }
      );
    }

    const user = await userResponse.json();
    const body = await request.json();

    const amount = Number(body.amount);
    const msisdn = String(body.msisdn || "").trim();

    if (!Number.isInteger(amount) || amount < 5000 || amount > 5000000) {
      return Response.json(
        { success: false, message: "Amount must be UGX 5,000–5,000,000." },
        { status: 400 }
      );
    }

    if (!/^(?:\+?256|0)7\d{8}$/.test(msisdn)) {
      return Response.json(
        { success: false, message: "Enter a valid Ugandan mobile money number." },
        { status: 400 }
      );
    }

    const reference =
      "SW" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);

    // Save pending payment BEFORE contacting Morzepay
    const saveResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/morzepay_payments`,
      {
        method: "POST",
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify({
          user_id: user.id,
          payment_reference: reference,
          amount,
          msisdn,
          status: "pending"
        })
      }
    );

    if (!saveResponse.ok) {
      return Response.json(
        { success: false, message: "Could not save payment record. Please try again." },
        { status: 500 }
      );
    }

    // Start Morzepay collection
    const paymentResponse = await fetch(
      "https://morzepay.com/v1/deposits",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.MORZEPAY_SECRET_KEY}`,
          "Content-Type": "application/json",
          "Idempotency-Key": reference
        },
        body: JSON.stringify({
          wallet_id: env.MORZEPAY_WALLET_ID,
          msisdn,
          amount,
          reference,
          fee_bearer: "customer",
          description: "SOL WIND wallet deposit",
          metadata: {
            user_id: user.id,
            platform: "SOL WIND"
          }
        })
      }
    );

    const result = await paymentResponse.json().catch(() => ({}));

    // Mark a definite API rejection as failed
    if (!paymentResponse.ok) {
      await fetch(
        `${env.SUPABASE_URL}/rest/v1/morzepay_payments?payment_reference=eq.${encodeURIComponent(reference)}`,
        {
          method: "PATCH",
          headers: {
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ status: "failed" })
        }
      );
    }

    return Response.json(
      {
        ...result,
        reference,
        payment_status: paymentResponse.ok ? "pending" : "failed"
      },
      { status: paymentResponse.status }
    );

    } catch (error) {
    console.error("SOL WIND Morzepay error:", error);

    return Response.json(
      {
        success: false,
        message: error.message || "Unknown payment error."
      },
      { status: 500 }
    );
  }
}

