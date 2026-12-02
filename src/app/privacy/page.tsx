import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Política de privacidad | Pulso",
  description: "Información detallada sobre los datos que Pulso recopila, usa, almacena y comparte.",
};

const sections = [
  {
    id: "responsable",
    title: "1. Quién opera el servicio y quién decide sobre los datos",
    content: (
      <>
        <p>Pulso es una plataforma de ImpulsaTEC para gestionar correos, calendarios, casos, documentos, tareas, aprobaciones, conversaciones y automatizaciones empresariales, incluyendo funciones asistidas por inteligencia artificial. Esta política explica cómo se tratan los datos cuando una organización usa la plataforma o conecta una integración.</p>
        <p>La empresa que contrata la plataforma es responsable de decidir qué información incorpora sobre sus clientes, proveedores, colaboradores y contactos, para qué la usa, qué usuarios autoriza y qué automatizaciones configura. Esa empresa debe informar a las personas correspondientes y contar con las bases legales necesarias.</p>
        <h3>Tratamiento según la modalidad</h3>
        <p>Si el Cliente compra la plataforma, es responsable de su administración y del tratamiento, seguridad, conservación y protección de los datos que procese en ella. ImpulsaTEC tratará esos datos únicamente si el Cliente contrata servicios que lo requieran o si existe otra obligación legal aplicable.</p>
        <p>Si el Cliente arrienda la plataforma, ImpulsaTEC la administra y trata los datos por cuenta del Cliente para prestar, mantener y proteger el servicio, conforme al acuerdo comercial y la legislación aplicable. ImpulsaTEC mantiene la confidencialidad de los datos y limita el acceso al personal y proveedores que lo necesiten para esas finalidades.</p>
        <p>Esta política describe las prácticas de ImpulsaTEC. No sustituye los avisos de privacidad que cada Cliente deba proporcionar ni constituye una certificación ISO 27001 u otra certificación de seguridad.</p>
      </>
    ),
  },
  {
    id: "datos",
    title: "2. Datos que podemos tratar",
    content: (
      <>
        <p>Los datos dependen de las funciones e integraciones que habilite cada organización. Pueden incluir:</p>
        <ul>
          <li><strong>Cuenta y organización:</strong> nombre, correo electrónico, identificador de usuario, organización, departamento, rol, estado de la cuenta, invitaciones, preferencias y número de WhatsApp cuando el usuario lo registra para usar ese canal.</li>
          <li><strong>Registros de trabajo:</strong> contactos, casos, asignaciones, notas, tareas, aprobaciones, seguimientos, acciones, delegaciones, ejecuciones de automatización y eventos de calendario.</li>
          <li><strong>Correo conectado:</strong> dirección del buzón, remitente, destinatarios, copias, asunto, contenido del mensaje, fecha, identificadores de conversación, categorías disponibles e indicadores de adjuntos. La sincronización ordinaria puede guardar el contenido del mensaje y sus metadatos; los adjuntos se tratan cuando la función correspondiente los carga, analiza o adjunta a un envío.</li>
          <li><strong>Calendario conectado:</strong> nombre y dirección de la cuenta, calendarios seleccionados y, según la acción, título, descripción, fecha, hora, zona horaria, ubicación, asistentes y enlace de reunión.</li>
          <li><strong>Documentos y conversaciones:</strong> archivos cargados por usuarios o recibidos por canales autorizados, su contenido cuando se solicita análisis, instrucciones, mensajes enviados al asistente, respuestas, resúmenes y memorias que el usuario decida guardar.</li>
          <li><strong>WhatsApp:</strong> número, contenido de mensajes, identificadores de entrega, respuestas interactivas y archivos multimedia enviados por usuarios autorizados cuando la organización habilita la integración.</li>
          <li><strong>Datos de conexión:</strong> proveedor, permisos autorizados, estado de la integración y tokens de acceso y renovación. Los tokens OAuth se cifran antes de guardarse.</li>
          <li><strong>Datos técnicos y de seguridad:</strong> registros de acceso, actividad, solicitudes, acciones, confirmaciones, errores, ejecuciones y eventos necesarios para operar el servicio, investigar problemas, demostrar autorizaciones y proteger las cuentas.</li>
        </ul>
        <p>Los correos, documentos, conversaciones y formularios pueden contener datos personales o sensibles que una organización haya recibido de terceros. Pulso no limita automáticamente todo tipo de dato sensible antes de su incorporación; por ello, la organización debe cargar únicamente la información necesaria, aplicar minimización en sus propios procesos y contar con las autorizaciones que correspondan.</p>
      </>
    ),
  },
  {
    id: "finalidades",
    title: "3. Cómo usamos los datos",
    content: (
      <>
        <p>Usamos los datos para autenticar usuarios, aplicar permisos por organización y rol, mostrar y mantener registros de trabajo, sincronizar integraciones, ejecutar automatizaciones, prestar soporte, proteger el servicio, investigar incidentes y cumplir obligaciones legales.</p>
        <p>Cuando una persona conecta un buzón, usamos los permisos concedidos para sincronizar mensajes y mostrarlos en la bandeja de la organización. Las funciones habilitadas pueden analizar mensajes, asociarlos a casos y preparar borradores. El envío de un mensaje se realiza cuando un usuario autorizado inicia o confirma esa acción según el control configurado.</p>
        <p>Cuando una persona conecta un calendario, usamos los permisos concedidos para consultar los calendarios disponibles y, según la función utilizada, sincronizar, crear, actualizar o cancelar eventos.</p>
        <p>Procesamos documentos, conversaciones, eventos e instrucciones cuando el usuario solicita análisis, respuestas del asistente o automatizaciones. También registramos confirmaciones, rechazos y resultados para mantener trazabilidad operativa.</p>
        <p>No vendemos datos personales ni usamos los datos obtenidos de Google para publicidad.</p>
      </>
    ),
  },
  {
    id: "google",
    title: "4. Datos de Google y permisos de Gmail",
    content: (
      <>
        <p>Si conectas una cuenta de Google, Pulso recibe la dirección e identidad básica de la cuenta y accede a los datos de Gmail o Google Calendar cubiertos por los permisos aceptados en la pantalla de consentimiento. En correo, esto puede incluir mensajes, remitentes, destinatarios, asunto, contenido, fecha, conversación y categorías. En Calendar, puede incluir calendarios y detalles de eventos, como título, horario, asistentes y ubicación.</p>
        <p>Usamos esos datos únicamente para ofrecer las funciones que la organización habilita: mostrar y sincronizar correo, analizar mensajes a solicitud del usuario, preparar borradores, enviar mensajes iniciados o confirmados por un usuario autorizado y gestionar eventos de calendario. No vendemos datos de Google, no los usamos para publicidad y no los usamos para entrenar modelos generales de inteligencia artificial o aprendizaje automático.</p>
        <p>Cuando una función solicitada requiere análisis mediante inteligencia artificial, el contenido pertinente puede enviarse a los proveedores de IA descritos en esta política para producir ese resultado. No autorizamos que esos proveedores usen los datos de Google para entrenar modelos generales.</p>
        <p>El uso de información recibida de las API de Google cumple con la <a href="https://developers.google.com/terms/api-services-user-data-policy">Política de datos de usuario de los servicios API de Google</a>, incluidos sus requisitos de uso limitado. Puedes retirar el acceso desde la configuración de Pulso o desde los controles de seguridad de tu cuenta de Google. Al desconectar una cuenta, eliminamos de la conexión los tokens almacenados; los correos o eventos ya importados permanecen en el espacio de la organización hasta que se aplique la eliminación correspondiente.</p>
      </>
    ),
  },
  {
    id: "ia",
    title: "5. Inteligencia artificial, acciones y control humano",
    content: (
      <>
        <p>Las funciones asistidas por inteligencia artificial pueden resumir, clasificar o analizar instrucciones, correos, casos, documentos y conversaciones, preparar borradores o sugerencias y proponer acciones operativas. En las funciones que lo requieren, el texto pertinente y el contexto necesario se envían a proveedores de modelos, incluidos OpenAI y Anthropic, para obtener una respuesta. Los resultados se guardan en el espacio de la organización cuando la función lo requiere.</p>
        <p>Los modelos pueden equivocarse, omitir información o producir resultados incompletos. La persona usuaria y la organización deben revisar los resultados antes de tomar decisiones, modificar registros, comunicarse con terceros o basar en ellos decisiones de impacto relevante.</p>
        <p>Pulso valida en el servidor las acciones que el asistente puede proponer. Determinadas acciones sensibles quedan pendientes hasta que un usuario autorizado las confirme. La confirmación de ese usuario constituye autorización para ejecutar la acción mostrada; esa confirmación es suficiente para que Pulso ejecute la acción dentro del alcance mostrado.</p>
        <p>Pulso no usa el contenido de correos o documentos de una organización para entrenar modelos generales. El contenido se procesa para responder a la función solicitada y no se utiliza para publicidad.</p>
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
          <li><strong>Twilio:</strong> procesamiento de mensajes y archivos de WhatsApp cuando la organización habilita esa integración.</li>
        </ul>
        <p>Supabase y Vercel pueden sustituirse por otros proveedores cuando se acuerde con el Cliente, según sus necesidades o preferencias y la viabilidad técnica de la implementación. Los proveedores utilizados dependerán de la configuración contratada y se informarán al Cliente.</p>
        <p>El acuerdo de tratamiento de datos aplicable identificará los subencargados y las condiciones para notificarlos o modificarlos. Cuando la ley lo exija, se solicitará la autorización correspondiente y se permitirá al Cliente presentar objeciones.</p>
        <p>Estos proveedores reciben los datos necesarios para la función correspondiente y los procesan conforme a sus términos y compromisos de servicio. No compartimos datos de Google con terceros para publicidad ni para fines independientes de Pulso. También podemos divulgar información si una norma, autoridad competente o necesidad de seguridad lo requiere.</p>
        <p>Algunos proveedores pueden procesar información fuera del país donde se encuentra la organización o el usuario. El lugar de procesamiento depende de la infraestructura y configuración del proveedor. Cuando corresponda, ImpulsaTEC aplica las garantías legales disponibles para transferencias internacionales.</p>
      </>
    ),
  },
  {
    id: "seguridad",
    title: "7. Medidas de seguridad y responsabilidad compartida",
    content: (
      <>
        <p>Cuando ImpulsaTEC administra el servicio, aplica medidas técnicas y organizativas razonables según la configuración contratada. Entre ellas pueden incluirse autenticación de usuarios, controles de acceso por organización, rol, departamento y conversación, transporte cifrado, cifrado de tokens OAuth antes de guardarlos, validación de acciones del asistente en el servidor, registros operativos y controles de integridad en integraciones.</p>
        <p>Ninguna medida elimina por completo el riesgo. El Cliente es responsable de proteger credenciales y dispositivos, asignar roles correctamente, retirar accesos de personas que ya no los necesitan, revisar las confirmaciones antes de autorizarlas, configurar integraciones de forma apropiada y aplicar sus propias políticas de seguridad.</p>
        <p>Si el Cliente compra y administra la plataforma, la implementación, actualización, respaldo, monitoreo y endurecimiento de su entorno son responsabilidad del Cliente, salvo que contrate expresamente esos servicios a ImpulsaTEC.</p>
        <h3>Incidentes de seguridad</h3>
        <p>Si ImpulsaTEC conoce una violación de seguridad que afecte datos tratados por cuenta del Cliente, le informará sin dilación indebida y compartirá la información disponible para ayudarle a evaluar el incidente y cumplir sus obligaciones. Los plazos y la colaboración adicional se regirán por el acuerdo aplicable y la ley.</p>
      </>
    ),
  },
  {
    id: "conservacion",
    title: "8. Conservación y eliminación",
    content: (
      <>
        <p>Conservamos los datos de trabajo mientras sean necesarios para prestar el servicio, mantener trazabilidad, resolver disputas, proteger la seguridad o cumplir obligaciones legales. Los periodos específicos de conservación, exportación y eliminación deben definirse en el acuerdo comercial o en el acuerdo de tratamiento de datos aplicable.</p>
        <p>Algunos archivos o resultados temporales pueden tener fechas de expiración o procesos de depuración operativos. Los resúmenes, análisis, registros o documentos derivados pueden permanecer en el espacio de la organización aunque el archivo temporal de origen se depure, salvo que también se solicite o configure su eliminación.</p>
        <p>Al desconectar una integración, eliminamos los tokens almacenados de esa conexión. Los mensajes, documentos, eventos o registros ya incorporados al espacio de la organización no se borran automáticamente por esa sola desconexión.</p>
        <p>Las solicitudes de eliminación se atienden conforme a la legislación aplicable y al acuerdo comercial. Las copias de seguridad, registros necesarios para seguridad o información que deba conservarse por ley pueden permanecer durante el periodo permitido o exigido antes de su eliminación definitiva.</p>
      </>
    ),
  },
  {
    id: "derechos",
    title: "9. Derechos y controles",
    content: (
      <>
        <p>Según la legislación aplicable, puedes solicitar acceso, corrección, actualización, eliminación, limitación u oposición al tratamiento, o retirar un consentimiento cuando corresponda. También puedes desconectar tus integraciones y retirar permisos desde el proveedor externo.</p>
        <p>Si tus datos están en el espacio de una empresa cliente, dirige la solicitud a esa empresa. ImpulsaTEC ayudará al Cliente a atender solicitudes relacionadas con datos procesados por cuenta suya. Para consultas sobre datos de cuenta o sobre el tratamiento realizado por ImpulsaTEC, escribe a <a href="mailto:legal@impulsatec.com">legal@impulsatec.com</a>.</p>
        <p>Para proteger tus datos, podemos solicitar información razonable para verificar tu identidad o tu relación con la organización. Atenderemos las solicitudes dentro de los plazos previstos por la legislación aplicable o por el acuerdo comercial correspondiente. También puedes acudir a la autoridad de protección de datos competente cuando corresponda.</p>
        <h3>Legislación aplicable</h3>
        <p>Según las circunstancias del tratamiento, pueden aplicar las leyes de Nicaragua, incluidas las relativas a protección de datos, comercio electrónico y ciberdelitos, o las normas obligatorias de otras jurisdicciones y los acuerdos internacionales pertinentes. La nacionalidad por sí sola no determina la legislación aplicable ni los derechos de las personas cuyos datos se tratan.</p>
        <p>El acuerdo comercial precisará la ley aplicable al contrato, sin excluir las normas obligatorias que protejan a las personas cuyos datos se tratan.</p>
      </>
    ),
  },
  {
    id: "cambios-contacto",
    title: "10. Cambios y contacto",
    content: (
      <>
        <p>Actualizaremos esta página cuando cambien de forma relevante las funciones, los datos tratados o esta política. Publicaremos la versión vigente aquí y comunicaremos los cambios importantes a través de un canal razonable.</p>
        <p>Pulso es operada por ImpulsaTEC. Para preguntas sobre privacidad, seguridad, datos de Google o solicitudes de eliminación, contacta a <a href="mailto:legal@impulsatec.com">legal@impulsatec.com</a>.</p>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Privacidad"
      title="Política de privacidad"
      intro="Esta política detalla qué datos trata Pulso, cómo se usan en operaciones e inteligencia artificial, qué proveedores intervienen y cómo se distribuyen las responsabilidades de seguridad y conservación."
      effectiveDate="1 de diciembre de 2026"
      sections={sections}
      otherDocument={{ href: "/terms", label: "Ver condiciones de servicio" }}
    />
  );
}
