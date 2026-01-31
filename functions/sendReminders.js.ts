import { createClientFromRequest } from 'npm:@base44/sdk@0.7.1';

/**
 * SEND REMINDERS - CRON JOB
 * 
 * Denna funktion körs regelbundet (t.ex. varje timme) och skickar
 * påminnelser till kunder som har bokningar inom 24h.
 * 
 * VIKTIGT: Denna måste konfigureras som en Scheduled Function (Cron Job)
 * i Base44 Dashboard → Backend → Scheduled Jobs
 * 
 * Kör-schema: Varje timme (0 * * * *)
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    console.log("⏰ Cron job startat - kollar bokningar för påminnelser");

    // 1. Hämta alla bokningar som är inom 24h och inte har fått påminnelse
    const now = new Date();
    const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    
    // Formatera datum till YYYY-MM-DD
    const todayStr = now.toISOString().split('T')[0];
    const tomorrowStr = in24Hours.toISOString().split('T')[0];

    console.log("📅 Söker bokningar för:", todayStr, "till", tomorrowStr);

    // Hämta alla bokningar för idag och imorgon
    const allAppointments = await base44.asServiceRole.entities.Appointment.list();
    
    const upcomingAppointments = allAppointments.filter(apt => {
      const aptDate = apt.appointment_date;
      return (aptDate === todayStr || aptDate === tomorrowStr) && 
             apt.status !== 'avbokad' &&
             !apt.reminder_sent;  // Antag att vi lägger till detta fält
    });

    console.log(`📋 Hittade ${upcomingAppointments.length} bokningar att skicka påminnelser till`);

    let sentCount = 0;
    let errorCount = 0;

    // 2. För varje bokning - kolla om den är exakt 24h bort
    for (const appointment of upcomingAppointments) {
      try {
        // Hämta business för att få reminder-inställningar
        const business = await base44.asServiceRole.entities.Business.get(appointment.business_id);
        
        // Kolla om företaget har aktiverat påminnelser
        if (!business.send_customer_reminders) {
          console.log(`⏭️ Påminnelser är avstängda för ${business.business_name}`);
          continue;
        }

        // Beräkna när påminnelsen ska skickas
        const reminderHoursBefore = business.reminder_hours_before || 24;
        const appointmentDateTime = new Date(`${appointment.appointment_date}T${appointment.appointment_time}`);
        const reminderTime = new Date(appointmentDateTime.getTime() - reminderHoursBefore * 60 * 60 * 1000);
        
        // Kolla om det är dags att skicka
        if (now >= reminderTime && now < appointmentDateTime) {
          // 3. Förbered påminnelse från mall
          const template = business.reminder_template || 
            "Hej {name}! Påminnelse: Du har en bokad tid för {service} imorgon {date} kl {time} hos {business_name}.";

          const message = template
            .replace("{name}", appointment.customer_name)
            .replace("{service}", appointment.service)
            .replace("{date}", appointment.appointment_date)
            .replace("{time}", appointment.appointment_time)
            .replace("{business_name}", business.business_name)
            .replace("{phone}", business.phone || "");

          // 4. Skicka SMS via Twilio
          const twilioResponse = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${Deno.env.get("TWILIO_ACCOUNT_SID")}/Messages.json`,
            {
              method: "POST",
              headers: {
                "Authorization": `Basic ${btoa(Deno.env.get("TWILIO_ACCOUNT_SID") + ":" + Deno.env.get("TWILIO_AUTH_TOKEN"))}`,
                "Content-Type": "application/x-www-form-urlencoded"
              },
              body: new URLSearchParams({
                From: business.twilio_phone_number,
                To: appointment.customer_phone,
                Body: message
              })
            }
          );

          if (twilioResponse.ok) {
            console.log(`✅ Påminnelse skickad till ${appointment.customer_name}`);
            
            // Markera som skickad (behöver lägga till detta fält i Appointment entity)
            await base44.asServiceRole.entities.Appointment.update(appointment.id, {
              reminder_sent: true,
              reminder_sent_date: now.toISOString()
            });
            
            sentCount++;
          } else {
            const error = await twilioResponse.text();
            console.error(`❌ Kunde inte skicka påminnelse:`, error);
            errorCount++;
          }
        }
      } catch (error) {
        console.error(`❌ Fel vid skickning av påminnelse till ${appointment.customer_name}:`, error);
        errorCount++;
      }
    }

    console.log(`✅ Cron job slutfört: ${sentCount} påminnelser skickade, ${errorCount} fel`);

    return Response.json({ 
      success: true,
      sent: sentCount,
      errors: errorCount,
      checked: upcomingAppointments.length
    });

  } catch (error) {
    console.error("❌ Kritiskt fel i sendReminders:", error);
    return Response.json({ 
      success: false, 
      error: error.message 
    }, { status: 500 });
  }
});

/**
 * KONFIGURERA DETTA SOM CRON JOB:
 * 
 * 1. Gå till Base44 Dashboard → Backend → Scheduled Jobs
 * 2. Skapa ny Scheduled Job
 * 3. Välj denna funktion: sendReminders
 * 4. Sätt schema: 0 * * * * (varje hel timme)
 * 5. Aktivera
 * 
 * Då kommer denna funktion köras automatiskt varje timme
 * och skicka påminnelser till alla som har bokningar inom 24h!
 * 
 * VIKTIGT: Lägg till fält i Appointment entity:
 * - reminder_sent (boolean)
 * - reminder_sent_date (string)
 * 
 * Så att vi inte skickar samma påminnelse flera gånger!
 */