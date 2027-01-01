// The kafka module of the stub (spec/kafka.md): topics kept in memory, one partition each. The self-test reads and
// writes them with kafka-cli.mjs. Faults: kafkaNothingWritten, kafkaWrongKey, kafkaNoContentType, kafkaRefusedWritten,
// kafkaRepeatTwice, kafkaNoTenantAccepted, kafkaOtherTenantAccepted, kafkaForgedAccepted,
// kafkaOtherDataAccepted, kafkaNoDataRefused, kafkaBase64Accepted

export const KAFKA_TOPICS = { out: "eolent.out", trusted: "eolent.in", tenant: "eolent.in.a" };

export function createKafka({ fault, tenantA, createWidget, addEntry }) {
  const topics = new Map();
  const seen = new Set();
  const topic = (name) => topics.get(name) ?? topics.set(name, []).get(name);

  // What the handler of the conformance type does: a widget named after the marker, once per source and id.
  function consume(name, value) {
    const event = JSON.parse(value);
    let tenant = event.tenantid;
    if (name === KAFKA_TOPICS.tenant) {
      if (tenant !== undefined && tenant !== tenantA && fault !== "kafkaOtherTenantAccepted") return;
      tenant ??= tenantA;
    } else if (tenant === undefined) {
      if (fault !== "kafkaNoTenantAccepted") return;
      tenant = tenantA;
    }
    if (event.data_base64 !== undefined && event.data_base64 !== null && fault !== "kafkaBase64Accepted") return;
    const { data } = event;
    if (data === undefined || data === null) {
      if (fault === "kafkaNoDataRefused") return;
    } else if ((typeof data !== "object" || Array.isArray(data)) && fault !== "kafkaOtherDataAccepted") return;
    const forged = decodeURIComponent(event.source).toLowerCase().startsWith("urn:eolent:") || event.type === "widgets.widget.created";
    if (forged && fault !== "kafkaForgedAccepted") return;
    const claim = `${name}|${tenant}|${event.source}|${event.id}`;
    if (seen.has(claim) && fault !== "kafkaRepeatTwice") return;
    seen.add(claim);
    // Every accepted message is an entry of Kafka.Messages.Handle; only the conformance type has a subscriber.
    addEntry(tenant, event.id);
    const marker = data?.marker;
    if ((forged || event.type === "conformance.kafka.received") && marker !== undefined) createWidget(tenant, marker);
  }

  return {
    // An event of the application: written when the module sends it.
    publish(event) {
      if (event.tenantid === undefined || fault === "kafkaNothingWritten") return;
      topic(KAFKA_TOPICS.out).push({
        key: fault === "kafkaWrongKey" ? event.subject : `${event.tenantid}/${event.subject}`,
        headers: fault === "kafkaNoContentType" ? {} : { "content-type": "application/cloudevents+json" },
        value: JSON.stringify(event)
      });
    },
    // A change that was refused. The fault writes its event all the same.
    refused(event) {
      if (fault === "kafkaRefusedWritten") this.publish(event);
    },
    read: (name) => topic(name),
    write(name, key, value) {
      topic(name).push({ key, headers: {}, value });
      setTimeout(() => {
        try {
          consume(name, value);
        } catch {
          // A message that cannot be read (not JSON, a source with a broken percent escape) is refused; the stub goes on.
        }
      }, 5);
    }
  };
}
