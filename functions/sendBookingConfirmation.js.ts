import { createClientFromRequest } from 'npm:@base44/sdk@0.7.1';

/**
 * SEND BOOKING CONFIRMATION - UPPDATERAD FÖR 46ELKS!
 * 
 * Denna funktion skickar SMS och Email-bekräftelse när en bokning skapas.
 * 
 * SMS: Skickas till KUNDEN via 46elks
 * EMAIL: Skickas till FÖRETAGET via Resend
 * 
 * TRIGGER: Anropas automatiskt när en ny Appointment skapas via AI
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    // 1. Ta emot booking-data
    const { appointmentId } = await req.json();
    
    console.log("📧 Skickar bekräftelse för bokning:", appointmentId);

    // 2. Hämta appointment och business
    const appointment = await base44.asServiceRole.entities.Appointment.get(appointmentId);
    const business = await base44.asServiceRole.entities.Business.get(appointment.business_id);

    // 3. Förbered SMS-meddelande från mall
    const template = business.confirmation_template || 
      "Hej {name}! Din tid för {service} är bokad {date} kl {time} hos {business_name}. Välkommen!";

    const smsMessage = template
      .replace("{name}", appointment.customer_name)
      .replace("{service}", appointment.service)
      .replace("{date}", appointment.appointment_date)
      .replace("{time}", appointment.appointment_time)
      .replace("{business_name}", business.business_name)
      .replace("{phone}", business.phone || "");

    console.log("📝 SMS-meddelande förberett:", smsMessage);

    let smsSent = false;
    let emailSent = false;

    // 4. Skicka SMS till KUNDEN via 46elks
    if (business.twilio_phone_number && appointment.customer_phone) {
      try {
        const elksResponse = await fetch("https://api.46elks.com/a1/sms", {
          method: "POST",
          headers: {
            "Authorization": `Basic ${btoa(Deno.env.get("ELKS_USERNAME") + ":" + Deno.env.get("ELKS_PASSWORD"))}`,
            "Content-Type": "application/x-www-form-urlencoded"
          },
          body: new URLSearchParams({
            from: business.twilio_phone_number, // Företagets 46elks-nummer
            to: appointment.customer_phone,
            message: smsMessage
          })
        });

        if (elksResponse.ok) {
          const result = await elksResponse.json();
          console.log("✅ SMS skickat till kund via 46elks:", result.id);
          smsSent = true;
        } else {
          const error = await elksResponse.text();
          console.error("❌ 46elks SMS-fel:", error);
        }
      } catch (smsError) {
        console.error("❌ Kunde inte skicka SMS:", smsError);
      }
    } else {
      console.log("⚠️ Inget 46elks-nummer konfigurerat, skippar SMS");
    }

    // 5. Skicka EMAIL till FÖRETAGET via Resend
    if (business.email) {
      try {
        const emailResponse = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            from: "BokningsAssistenten <noreply@resend.dev>",
            to: business.email,
            subject: `🎉 Ny bokning: ${appointment.customer_name} - ${appointment.service}`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #84CC16; border-bottom: 2px solid #84CC16; padding-bottom: 10px;">
                  📅 Ny bokning mottagen!
                </h2>
                
                <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0;">
                  <h3 style="margin-top: 0; color: #333;">Bokningsdetaljer:</h3>
                  <table style="width: 100%; border-collapse: collapse;">
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Kund:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.customer_name}</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Telefon:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.customer_phone}</td>
                    </tr>
                    ${appointment.customer_email ? `
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Email:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.customer_email}</td>
                    </tr>
                    ` : ''}
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Tjänst:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.service}</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Datum:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.appointment_date}</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Tid:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.appointment_time}</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Varaktighet:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.duration_minutes} minuter</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Pris:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.price} kr</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px 0; color: #666;"><strong>Status:</strong></td>
                      <td style="padding: 8px 0; color: #333;">
                        <span style="background: #84CC16; color: white; padding: 4px 8px; border-radius: 4px; font-size: 12px;">
                          ${appointment.status}
                        </span>
                      </td>
                    </tr>
                    ${appointment.notes ? `
                    <tr>
                      <td style="padding: 8px 0; color: #666; vertical-align: top;"><strong>Anteckningar:</strong></td>
                      <td style="padding: 8px 0; color: #333;">${appointment.notes}</td>
                    </tr>
                    ` : ''}
                  </table>
                </div>

                <div style="background: #84CC16; color: black; padding: 15px; border-radius: 8px; margin: 20px 0; text-align: center;">
                  <p style="margin: 0; font-size: 14px;">
                    ✅ SMS-bekräftelse skickad till kunden
                  </p>
                </div>

                <p style="color: #666; font-size: 14px; margin-top: 30px;">
                  Logga in i din dashboard för att se fler detaljer och hantera bokningen.
                </p>

                <hr style="border: none; border-top: 1px solid #ddd; margin: 30px 0;">
                
                <p style="color: #999; font-size: 12px; text-align: center;">
                  Detta är en automatisk bekräftelse från BokningsAssistenten AI<br>
                  Bokad via AI-receptionist Evelina
                </p>
              </div>
            `
          })
        });

        if (emailResponse.ok) {
          const result = await emailResponse.json();
          console.log("✅ Email skickat till företag:", result.id);
          emailSent = true;
        } else {
          const error = await emailResponse.text();
          console.error("❌ Resend email-fel:", error);
        }
      } catch (emailError) {
        console.error("❌ Kunde inte skicka email:", emailError);
      }
    } else {
      console.log("⚠️ Ingen företags-email konfigurerad, skippar email");
    }

    // 6. Uppdatera appointment att bekräftelse är skickad
    await base44.asServiceRole.entities.Appointment.update(appointmentId, {
      confirmation_sent: true
    });

    console.log("✅ Bekräftelse-flagga uppdaterad");

    return Response.json({ 
      success: true, 
      message: "Bekräftelse skickad",
      sms_sent: smsSent,
      email_sent: emailSent
    });

  } catch (error) {
    console.error("❌ Fel i sendBookingConfirmation:", error);
    return Response.json({ 
      success: false, 
      error: error.message 
    }, { status: 500 });
  }
});