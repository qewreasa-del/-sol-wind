
export async function onRequestPost({ request, env }) {
  try {
    // Verify the logged-in SOL WIND user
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

    if (!Number.isInteger(amount) || amount < 500 || amount > 5000000) {
      return Response.json(
        { success: false, message: "Amount must be UGX 500–5,000,000." },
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

    const result = await paymentResponse.json();

    return Response.json(result, {
      status: paymentResponse.status
    });

  } catch (error) {
    return Response.json(
      { success: false, message: "Payment request failed." },
      { status: 500 }
    );
  }
}

