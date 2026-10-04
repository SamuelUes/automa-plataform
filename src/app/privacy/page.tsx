import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Política de privacidad | Automa-Platform",
  description: "Información detallada sobre los datos que Automa-Platform recopila, usa, almacena y comparte.",
};

const sections = [
  {
    id: "responsable",
    title: "1. Quién opera el servicio",
    content: (
      <>
        <p>Automa-Platform es una plataforma de ImpulsaTEC para gestionar correos, calendarios, casos, documentos, tareas, aprobaciones y automatizaciones empresariales. Esta política explica cómo se tratan los datos cuando visitas el sitio, creas una cuenta o usas una integración.</p>
        <p>ImpulsaTEC administra los datos necesarios para crear cuentas, proteger el servicio y atender consultas. La empresa que contrata la plataforma decide qué información incorpora sobre sus clientes, proveedores, colaboradores y contactos, y para qué la usa. Para esos datos, la empresa cliente determina las finalidades y debe informar a las personas correspondientes.</p>
      </>
    ),
  },
  {
    id: "datos",
    title: "2. Datos que podemos tratar",
    content: (
      <>
        <p>Los datos dependen de las funciones que habilite cada organización. Pueden incluir:</p>
        <ul>
          <li><strong>Cuenta y organización:</strong> nombre, correo electrónico, identificador de usuario, organización, departamento, rol, estado de la cuenta e invitaciones.</li>
          <li><strong>Registros de trabajo:</strong> contactos, casos, asignaciones, notas, tareas, aprobaciones, seguimientos, acciones, ejecuciones de automatización y eventos de calendario.</li>
          <li><strong>Correo conectado:</strong> dirección del buzón, remitente, destinatarios, copias, asunto, contenido del mensaje, fecha, identificadores de conversación y categorías disponibles. La sincronización de correo guarda el contenido del mensaje y sus datos asociados; no descarga el contenido de los adjuntos como parte de esa sincronización.</li>
          <li><strong>Calendario conectado:</strong> nombre y dirección de la cuenta, calendarios seleccionados y, según la acción, título, descripción, fecha, hora, zona horaria, ubicación, asistentes y enlace de reunión.</li>
          <li><strong>Documentos y conversaciones:</strong> archivos que una persona carga, su contenido cuando se solicita análisis, instrucciones y mensajes enviados al asistente, respuestas, resúmenes y memorias que el usuario decida guardar.</li>
          <li><strong>Datos de conexión:</strong> proveedor, permisos autorizados, estado de la integración y tokens de acceso y renovación. Los tokens se cifran antes de guardarse.</li>
          <li><strong>Datos técnicos y de seguridad:</strong> registros de acceso, actividad, solicitudes, errores y eventos necesarios para operar el servicio, investigar problemas y proteger las cuentas.</li>
        </ul>
        <p>Los mensajes y documentos pueden incluir datos personales o sensibles que una organización haya recibido de terceros. La organización debe cargar únicamente información necesaria y contar con las autorizaciones que correspondan.</p>
      </>
    ),
  },
  {
    id: "finalidades",
    title: "3. Cómo usamos los datos",
    content: (
      <>
        <p>Usamos los datos para autenticar usuarios, aplicar permisos por organización y rol, mostrar y mantener los registros de trabajo, prestar soporte, proteger el servicio y cumplir obligaciones legales.</p>
        <p>Cuando una persona conecta un buzón, usamos los permisos concedidos para sincronizar mensajes y mostrarlos en la bandeja de la organización. Las funciones habilitadas pueden analizar mensajes, asociarlos a casos y preparar borradores. El envío de un mensaje se realiza cuando un usuario inicia o aprueba esa acción.</p>
        <p>Cuando una persona conecta un calendario, usamos los permisos concedidos para consultar los calendarios disponibles y, según la función que se utilice, sincronizar, crear, actualizar o cancelar eventos.</p>
        <p>También procesamos documentos, conversaciones, eventos e instrucciones cuando el usuario solicita una función de análisis o automatización. No vendemos datos personales ni usamos los datos obtenidos de Google para publicidad.</p>
      </>
    ),
  },
  {
    id: "google",
    title: "4. Datos de Google y permisos de Gmail",
    content: (
      <>
        <p>Si conectas una cuenta de Google, Automa-Platform recibe la dirección e identidad básica de la cuenta y accede a los datos de Gmail o Google Calendar cubiertos por los permisos que aceptas en la pantalla de consentimiento. En el correo, esto puede incluir mensajes, remitentes, destinatarios, asunto, contenido, fecha, conversación y categorías. En Calendar, puede incluir calendarios y detalles de eventos, como título, horario, asistentes y ubicación.</p>
        <p>Usamos esos datos únicamente para ofrecer las funciones que la organización habilita: mostrar y sincronizar correo, analizar mensajes a solicitud del usuario, preparar borradores, enviar mensajes iniciados o aprobados por un usuario y gestionar eventos de calendario. No vendemos datos de Google, no los usamos para publicidad y no los usamos para entrenar modelos generales de inteligencia artificial o aprendizaje automático.</p>
        <p>Cuando una función solicitada requiere análisis mediante inteligencia artificial, el contenido pertinente puede enviarse a los proveedores de IA descritos en esta política para producir ese resultado. No autorizamos que esos proveedores usen los datos de Google para entrenar modelos generales.</p>
        <p>El uso de información recibida de las API de Google cumple con la <a href="https://developers.google.com/terms/api-services-user-data-policy">Política de datos de usuario de los servicios API de Google</a>, incluidos sus requisitos de uso limitado. Puedes retirar el acceso desde la configuración de Automa-Platform o desde los controles de seguridad de tu cuenta de Google. Al desconectar una cuenta, eliminamos de la conexión los tokens almacenados; los correos o eventos ya importados permanecen en el espacio de la organización hasta que esta solicite su eliminación.</p>
      </>
    ),
  },
  {
    id: "ia",
    title: "5. Inteligencia artificial y automatizaciones",
    content: (
      <>
        <p>Las funciones asistidas por inteligencia artificial pueden resumir, clasificar o analizar instrucciones, correos, casos, documentos y conversaciones, y preparar borradores o sugerencias. En las funciones que lo requieren, el texto pertinente y el contexto necesario se envían a proveedores de modelos, incluidos OpenAI y Anthropic, para obtener una respuesta. Los resultados se guardan en el espacio de la organización cuando la función lo requiere.</p>
        <p>Los modelos pueden equivocarse o producir resultados incompletos. La persona usuaria debe revisarlos antes de tomar decisiones, modificar registros o comunicarse con terceros. Una acción que requiere aprobación no se ejecuta hasta que se cumpla el control de aprobación configurado.</p>
        <p>Automa-Platform no usa el contenido de correos o documentos de una organización para entrenar modelos generales. El contenido se procesa para responder a la función solicitada y no se utiliza para publicidad.</p>
      </>
    ),
  },
  {
    id: "proveedores",
    title: "6. Proveedores, divulgación y transferencias",
    content: (
      <>
        <p>Para operar la plataforma, podemos compartir los datos necesarios con proveedores que prestan servicios por cuenta de ImpulsaTEC:</p>
        <ul>
          <li><strong>Supabase:</strong> autenticación, base de datos, almacenamiento y ejecución de funciones de backend.</li>
          <li><strong>Vercel:</strong> alojamiento y entrega de la aplicación web.</li>
          <li><strong>n8n:</strong> ejecución y coordinación de automatizaciones.</li>
          <li><strong>OpenAI y Anthropic:</strong> procesamiento de solicitudes de inteligencia artificial cuando una función habilitada los utiliza.</li>
          <li><strong>Google y Microsoft:</strong> autenticación de las integraciones y acceso a los buzones o calendarios que el usuario conecta.</li>
          <li><strong>Twilio:</strong> procesamiento de mensajes de WhatsApp cuando la organización habilita esa integración.</li>
        </ul>
        <p>Estos proveedores reciben solo los datos necesarios para la función correspondiente y los procesan conforme a sus términos y compromisos de servicio. No compartimos datos de Google con terceros para publicidad ni para fines independientes de Automa-Platform. También podemos divulgar información si una norma, autoridad competente o necesidad de seguridad lo requiere.</p>
        <p>Algunos proveedores pueden procesar información fuera del país donde se encuentra la organización o el usuario. El lugar de procesamiento depende de la infraestructura y configuración del proveedor. Cuando corresponda, ImpulsaTEC aplica las garantías legales disponibles para transferencias internacionales.</p>
      </>
    ),
  },
  {
    id: "conservacion",
    title: "7. Seguridad y conservación",
    content: (
      <>
        <p>Aplicamos controles de acceso por organización y rol. Las conexiones usan transporte cifrado y los tokens OAuth se cifran antes de guardarse. Limitamos el acceso a datos al personal y proveedores que los necesitan para operar, mantener o proteger el servicio.</p>
        <p>Conservamos los datos de trabajo mientras la organización mantenga el servicio o hasta que solicite su eliminación, salvo que debamos conservarlos para cumplir la ley, resolver disputas o proteger la seguridad. Al cancelar el servicio, la organización puede solicitar la eliminación de sus datos. Las copias de respaldo se eliminan conforme a los ciclos de conservación del proveedor que las almacena; no fijamos en esta política un plazo único para todos los tipos de datos y respaldos.</p>
        <p>Al desconectar una integración, eliminamos los tokens de esa conexión, pero no se borran automáticamente los mensajes, documentos o eventos que ya se hayan incorporado al espacio de la organización. La organización puede solicitar su eliminación escribiendo al contacto indicado abajo.</p>
      </>
    ),
  },
  {
    id: "derechos",
    title: "8. Derechos y controles",
    content: (
      <>
        <p>Según la legislación aplicable, puedes solicitar acceso, corrección, actualización, eliminación, limitación u oposición al tratamiento, o retirar un consentimiento cuando corresponda. También puedes desconectar tus integraciones y retirar permisos desde el proveedor externo.</p>
        <p>Si tus datos están en el espacio de una empresa cliente, dirige la solicitud a esa empresa, que administra ese espacio. ImpulsaTEC ayudará al cliente a atender solicitudes relacionadas con datos procesados por cuenta suya. Para consultas sobre datos de cuenta o sobre el tratamiento realizado por ImpulsaTEC, escribe a <a href="mailto:legal@impulsatec.com">legal@impulsatec.com</a>.</p>
      </>
    ),
  },
  {
    id: "cambios-contacto",
    title: "9. Cambios y contacto",
    content: (
      <>
        <p>Actualizaremos esta página cuando cambien de forma relevante las funciones, los datos tratados o esta política. Publicaremos la versión vigente aquí y comunicaremos los cambios importantes a través de un canal razonable.</p>
        <p>Automa-Platform es operada por ImpulsaTEC. Para preguntas sobre privacidad, seguridad, datos de Google o solicitudes de eliminación, contacta a <a href="mailto:legal@impulsatec.com">legal@impulsatec.com</a>.</p>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Privacidad"
      title="Política de privacidad"
      intro="Esta política detalla qué datos trata Automa-Platform, cómo usa la información de Google, qué proveedores intervienen y cómo puedes ejercer tus controles."
      effectiveDate="30 de septiembre de 2026"
      sections={sections}
      otherDocument={{ href: "/terms", label: "Ver condiciones de servicio" }}
    />
  );
}
