import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Política de privacidad | Prologistica AI",
  description: "Conoce cómo ImpulsaTEC trata la información de las personas y organizaciones que usan Prologistica AI.",
};

const sections = [
  {
    id: "alcance",
    title: "1. Alcance y responsable",
    content: (
      <>
        <p>Esta Política de privacidad explica cómo ImpulsaTEC (&quot;ImpulsaTEC&quot;, &quot;nosotros&quot; o &quot;nuestro&quot;) recopila, usa, conserva y protege la información relacionada con Prologistica AI, una plataforma para gestionar operaciones, correos, calendarios, casos, automatizaciones y conversaciones asistidas por inteligencia artificial.</p>
        <p>ImpulsaTEC es responsable de la información necesaria para operar la plataforma, administrar cuentas, prestar soporte y mejorar la seguridad. Cuando una empresa contrata el servicio y carga información de sus clientes, proveedores, colaboradores o contactos, esa empresa decide para qué se usa esa información. En ese caso, la empresa cliente es responsable del tratamiento y debe contar con la base legal y las autorizaciones que correspondan.</p>
      </>
    ),
  },
  {
    id: "informacion",
    title: "2. Información que tratamos",
    content: (
      <>
        <p>Según cómo se use el servicio, podemos tratar:</p>
        <ul>
          <li><strong>Datos de cuenta:</strong> nombre, correo corporativo, cargo, organización, rol, preferencias y datos necesarios para autenticar el acceso.</li>
          <li><strong>Información operativa:</strong> casos, tareas, aprobaciones, notas, eventos, seguimientos, archivos y registros creados por una organización.</li>
          <li><strong>Datos de integraciones:</strong> identificadores y permisos necesarios para conectar servicios de correo, calendario, almacenamiento u otras herramientas autorizadas por la organización.</li>
          <li><strong>Contenido procesado:</strong> mensajes, documentos y otros datos que la empresa decida enviar a la plataforma o a sus automatizaciones.</li>
          <li><strong>Datos técnicos:</strong> dirección IP, navegador, dispositivo, registros de actividad, errores y eventos de seguridad.</li>
        </ul>
        <p>No solicitamos datos sensibles para operar el servicio. La organización cliente debe evitar cargar información que no sea necesaria para el uso contratado y debe aplicar sus propias reglas de clasificación y acceso.</p>
      </>
    ),
  },
  {
    id: "finalidades",
    title: "3. Para qué usamos la información",
    content: (
      <>
        <p>Usamos la información para prestar y mantener el servicio, permitir el trabajo colaborativo dentro de cada organización, ejecutar automatizaciones solicitadas, sincronizar integraciones autorizadas, atender solicitudes de soporte, prevenir abusos, detectar incidentes y cumplir obligaciones legales.</p>
        <p>También podemos usar información técnica y datos agregados que no permitan identificar a una persona para medir rendimiento, diagnosticar fallos y mejorar la plataforma. No vendemos información personal ni usamos el contenido de una organización para crear perfiles publicitarios.</p>
      </>
    ),
  },
  {
    id: "ia",
    title: "4. Inteligencia artificial y automatizaciones",
    content: (
      <>
        <p>Algunas funciones pueden analizar instrucciones, correos, casos, documentos o eventos para generar resúmenes, clasificaciones, sugerencias y acciones automatizadas. La disponibilidad y el alcance de estas funciones depende de la configuración de cada organización.</p>
        <p>La inteligencia artificial puede equivocarse. La empresa cliente y sus usuarios deben revisar los resultados antes de tomar decisiones relevantes, enviar comunicaciones, modificar registros o ejecutar acciones que puedan afectar a terceros. El uso de estas funciones no sustituye la supervisión humana ni el criterio profesional.</p>
        <p>Cuando recurrimos a proveedores tecnológicos para procesar solicitudes de IA, aplicamos controles contractuales y técnicos razonables y compartimos únicamente la información necesaria para prestar la función habilitada.</p>
      </>
    ),
  },
  {
    id: "comparticion",
    title: "5. Proveedores y transferencias",
    content: (
      <>
        <p>Podemos contratar proveedores que nos ayudan con alojamiento, autenticación, almacenamiento, correo, observabilidad, seguridad, pagos e inteligencia artificial. Estos proveedores solo pueden acceder a la información necesaria para prestar sus servicios y deben mantener medidas de protección adecuadas.</p>
        <p>Algunos proveedores pueden operar desde un país distinto al de la organización o del usuario. Al usar la plataforma, la organización reconoce que pueden existir transferencias internacionales y acepta que ImpulsaTEC adopte las garantías contractuales, técnicas o legales disponibles para proteger la información.</p>
        <p>También podremos revelar información cuando sea necesario para cumplir una obligación legal, responder a un requerimiento válido, proteger derechos y seguridad, investigar fraude o hacer cumplir nuestras condiciones.</p>
      </>
    ),
  },
  {
    id: "seguridad",
    title: "6. Seguridad y conservación",
    content: (
      <>
        <p>Aplicamos controles de acceso por organización y rol, autenticación, cifrado en tránsito, registros de actividad y medidas de respaldo y recuperación acordes con la naturaleza del servicio. Ningún servicio conectado a Internet puede garantizar seguridad absoluta, por lo que también pedimos a cada organización que proteja sus credenciales, limite permisos y revise las integraciones autorizadas.</p>
        <p>Conservamos la información mientras la cuenta esté activa o sea necesaria para prestar el servicio. Después de la cancelación, podemos conservar copias limitadas durante el tiempo necesario para cumplir obligaciones legales, resolver disputas, prevenir abuso o mantener respaldos que se eliminen conforme a sus ciclos habituales.</p>
      </>
    ),
  },
  {
    id: "derechos",
    title: "7. Derechos y solicitudes",
    content: (
      <>
        <p>Dependiendo de la legislación aplicable, puedes solicitar acceso, corrección, actualización, eliminación, limitación u oposición al tratamiento de tus datos, así como retirar un consentimiento cuando el tratamiento se base en él. También puedes presentar una reclamación ante la autoridad de protección de datos competente.</p>
        <p>Si tus datos aparecen dentro del espacio de una empresa cliente, normalmente debes dirigir la solicitud a esa empresa. ImpulsaTEC colaborará con el cliente cuando corresponda. Para consultas sobre el tratamiento que realiza ImpulsaTEC, escribe a <a href="mailto:legal@impulsatec.com">legal@impulsatec.com</a>.</p>
      </>
    ),
  },
  {
    id: "cambios",
    title: "8. Cambios y contacto",
    content: (
      <>
        <p>Podemos actualizar esta política para reflejar cambios en el servicio, en la ley o en nuestros procesos. Publicaremos la versión vigente en esta página y actualizaremos la fecha indicada al inicio. Si el cambio afecta de forma relevante los derechos de los usuarios, procuraremos notificarlo por un canal razonable.</p>
        <p>Para preguntas sobre privacidad, seguridad o ejercicio de derechos, contacta a <a href="mailto:legal@impulsatec.com">legal@impulsatec.com</a>. Antes de publicar este documento, la empresa debe completar y validar sus datos legales, domicilio, jurisdicción y canales oficiales de atención.</p>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Privacidad"
      title="Política de privacidad"
      intro="Explicamos qué información necesita Prologistica AI para funcionar, qué papel tiene ImpulsaTEC y qué responsabilidades conserva cada empresa que usa la plataforma."
      effectiveDate="23 de septiembre de 2026"
      sections={sections}
      otherDocument={{ href: "/terms", label: "Ver condiciones de servicio" }}
    />
  );
}
