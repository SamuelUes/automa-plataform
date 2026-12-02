import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Condiciones de servicio | Pulso",
  description: "Condiciones que regulan el acceso y uso de Pulso, producto operado por ImpulsaTEC.",
};

const sections = [
  {
    id: "partes",
    title: "1. Quiénes celebran este acuerdo",
    content: (
      <>
        <p>Estas Condiciones de servicio (&quot;Condiciones&quot;) regulan el acceso a Pulso (el &quot;Servicio&quot;), una plataforma operada por ImpulsaTEC (&quot;ImpulsaTEC&quot;, &quot;nosotros&quot; o &quot;nuestro&quot;). La persona que acepta estas Condiciones en nombre de una empresa declara que tiene autorización para obligarla.</p>
        <p>La empresa que contrata o habilita el Servicio es el &quot;Cliente&quot;. Las personas a las que el Cliente permite acceder son sus &quot;Usuarios autorizados&quot;. El Cliente es responsable de sus Usuarios autorizados, de la información que cargue, de los permisos que asigne y de las instrucciones que configure.</p>
      </>
    ),
  },
  {
    id: "servicio",
    title: "2. El Servicio",
    content: (
      <>
        <p>El Servicio proporciona herramientas para organizar operaciones, gestionar casos, consultar y sincronizar correos y calendarios, coordinar tareas, procesar documentos y conversaciones, ejecutar automatizaciones y usar funciones asistidas por inteligencia artificial. Las funciones disponibles pueden variar según el plan, la configuración del Cliente y las integraciones conectadas.</p>
        <h3>Modalidades de contratación</h3>
        <p>ImpulsaTEC puede vender la plataforma al Cliente o proporcionarla en arrendamiento. La modalidad, el alcance de la entrega y las condiciones de administración, soporte y mantenimiento se establecen en el acuerdo comercial.</p>
        <p>En caso de venta, una vez entregada la plataforma, el Cliente es responsable de su operación, administración, seguridad, mantenimiento y datos, salvo los servicios que contrate expresamente con ImpulsaTEC y las responsabilidades que la ley no permita excluir.</p>
        <p>En caso de arrendamiento, ImpulsaTEC administra y mantiene la plataforma conforme al acuerdo comercial y trata los datos del Cliente de manera confidencial, según la política de privacidad y la legislación aplicable. El Cliente sigue siendo responsable de sus usuarios, del contenido que incorpora, de la configuración de roles y aprobaciones y de sus instrucciones.</p>
        <p>Cuando administremos el Servicio, podemos actualizar, sustituir o retirar funciones para mantener la seguridad, cumplir la ley, corregir errores o mejorar el Servicio. Si un cambio reduce materialmente una función contratada, avisaremos con anticipación razonable cuando sea posible y el Cliente podrá tratar con ImpulsaTEC una solución o la terminación conforme al acuerdo comercial y la ley aplicable.</p>
      </>
    ),
  },
  {
    id: "cuentas-seguridad",
    title: "3. Cuentas, acceso y responsabilidad compartida",
    content: (
      <>
        <p>El Cliente debe proporcionar información correcta, mantenerla actualizada y proteger sus credenciales. Los accesos son individuales y no deben compartirse. El Cliente debe retirar de inmediato los permisos de cualquier persona que ya no necesite acceder y revisar periódicamente roles, departamentos, integraciones y canales habilitados.</p>
        <p>Según la configuración contratada, el Servicio puede aplicar autenticación, permisos por organización y rol, restricciones de acceso a conversaciones y casos, transporte cifrado, cifrado de tokens OAuth, registros operativos y validación de acciones sensibles. Estas medidas reducen riesgos, pero no eliminan la responsabilidad del Cliente ni garantizan seguridad absoluta.</p>
        <p>El Cliente es responsable de la seguridad de sus dispositivos, redes, cuentas externas, credenciales, procesos internos y decisiones de autorización. Si el Cliente administra una plataforma comprada, también es responsable de actualizaciones, copias de seguridad, monitoreo, endurecimiento del entorno y gestión de incidentes, salvo acuerdo distinto por escrito.</p>
        <p>Cuando ImpulsaTEC administre el Servicio, puede suspender o limitar una cuenta ante un riesgo de seguridad, uso ilegal, incumplimiento de estas Condiciones o afectación a otros clientes. La medida será proporcional al motivo; cuando sea posible, informaremos al Cliente y le daremos oportunidad de resolverlo. Ante un riesgo urgente, la suspensión puede ser inmediata y se notificará tan pronto como sea razonable.</p>
      </>
    ),
  },
  {
    id: "uso-aceptable",
    title: "4. Uso aceptable",
    content: (
      <>
        <p>El Cliente puede usar el Servicio únicamente para sus operaciones legítimas y de acuerdo con la ley. No puede:</p>
        <ul>
          <li>Usar el Servicio para cometer delitos, vulnerar derechos de terceros o enviar comunicaciones no autorizadas;</li>
          <li>Cargar malware, intentar acceder a cuentas ajenas, evadir controles o probar vulnerabilidades sin autorización escrita;</li>
          <li>Manipular el asistente, los mensajes, documentos o integraciones para eludir validaciones, permisos o confirmaciones;</li>
          <li>Copiar, revender, sublicenciar o explotar el Servicio fuera de lo permitido por el acuerdo comercial;</li>
          <li>Usar automatizaciones o resultados de IA como única base para decisiones que requieran revisión humana o que produzcan efectos legales relevantes;</li>
          <li>Usar el Servicio para crear un producto que compita directamente con la plataforma, salvo autorización escrita.</li>
        </ul>
        <p>El Cliente debe evitar incorporar datos sensibles, financieros, de identificación estatal o de alto impacto salvo que sean necesarios para su operación, cuente con base legal suficiente y haya evaluado el riesgo. La plataforma no garantiza que todo dato sensible sea detectado, bloqueado o eliminado automáticamente antes de su procesamiento.</p>
      </>
    ),
  },
  {
    id: "contenido",
    title: "5. Contenido del Cliente",
    content: (
      <>
        <p>El Cliente conserva sus derechos sobre los datos, documentos, mensajes, instrucciones y demás contenido que cargue o procese mediante el Servicio (&quot;Contenido del Cliente&quot;). El Cliente nos concede una licencia limitada para alojar, copiar, transmitir y procesar ese contenido únicamente para prestar, proteger y mantener el Servicio.</p>
        <p>El Cliente declara que tiene los derechos, permisos y bases legales necesarios para introducir el Contenido del Cliente y conectarlo con servicios externos. También debe informar a sus Usuarios y a las personas cuyos datos procese cuando la ley lo exija.</p>
        <p>El Cliente decide qué información incorpora y debe aplicar minimización en sus propios procesos. Pulso puede procesar el contenido completo de correos, documentos, conversaciones y registros necesarios para la función habilitada; el tratamiento no se limita a datos básicos de contacto.</p>
        <p>ImpulsaTEC puede generar datos técnicos y estadísticos agregados que no identifiquen al Cliente ni a una persona. Podemos usar esos datos para operar, medir y mejorar el Servicio.</p>
      </>
    ),
  },
  {
    id: "integraciones-ia",
    title: "6. Integraciones, IA y control humano",
    content: (
      <>
        <p>Cuando el Cliente conecta un servicio externo, autoriza a Pulso a intercambiar la información necesaria para ejecutar la función seleccionada. El uso de ese servicio externo también está sujeto a sus propios términos y políticas. El Cliente debe revisar permisos, límites y configuraciones antes de habilitar una integración.</p>
        <p>Las funciones de IA generan resultados probabilísticos y pueden contener errores, omisiones o información incompleta. El Cliente debe revisar los resultados y establecer controles adecuados antes de usarlos para comunicarse con terceros, modificar registros o ejecutar procesos de negocio. ImpulsaTEC no garantiza que un resultado generado sea exacto, completo o apropiado para una finalidad específica.</p>
        <p>Pulso puede validar en el servidor qué acciones puede proponer el asistente y exigir confirmación antes de ejecutar determinadas acciones sensibles. La confirmación de un Usuario autorizado constituye la aprobación del Cliente para ejecutar la acción mostrada dentro de su alcance. Consumida esa confirmación, Pulso puede ejecutar la acción sin requerir una aprobación adicional para la misma operación, salvo que el acuerdo comercial, una configuración específica o la política interna del Cliente la requiera.</p>
        <p>El Cliente determina qué usuarios tienen autoridad para iniciar o confirmar acciones. Debe capacitarlos para revisar el resumen, alcance, destinatarios, adjuntos y efectos antes de confirmar. Las acciones iniciadas o confirmadas por Usuarios autorizados se atribuyen al Cliente dentro de los permisos que haya configurado.</p>
      </>
    ),
  },
  {
    id: "datos-privacidad",
    title: "7. Protección de datos",
    content: (
      <>
        <p>Cada parte cumplirá las obligaciones de protección de datos que le correspondan. Cuando ImpulsaTEC trate datos por cuenta del Cliente en una modalidad de arrendamiento, lo hará conforme a las instrucciones documentadas del Cliente, el acuerdo comercial, la política de privacidad y cualquier acuerdo de tratamiento de datos aplicable.</p>
        <p>El Cliente determina las finalidades y medios del tratamiento de los datos que incorpora al Servicio. ImpulsaTEC no decide qué datos de clientes, proveedores o colaboradores debe cargar el Cliente ni valida por sí solo la base legal de cada tratamiento.</p>
        <p>Las medidas de seguridad, subencargados, transferencias, incidentes, conservación, exportación y eliminación se rigen por la política de privacidad y por el acuerdo comercial o de tratamiento de datos aplicable. La referencia a controles de seguridad no constituye por sí sola una certificación ISO 27001 ni una garantía de cumplimiento de las obligaciones propias del Cliente.</p>
      </>
    ),
  },
  {
    id: "propiedad",
    title: "8. Propiedad intelectual",
    content: (
      <>
        <p>En el arrendamiento, ImpulsaTEC y sus licenciantes conservan los derechos sobre el Servicio, su software, diseño, documentación, marcas y componentes. El Cliente recibe un derecho limitado, no exclusivo, no transferible y revocable para usar el Servicio durante la vigencia de su cuenta.</p>
        <p>En la venta, el acuerdo comercial identificará los entregables y determinará si se incluyen el código fuente, la documentación, las credenciales y los derechos para usar, modificar o transferir la plataforma. Los derechos sobre componentes de terceros seguirán sujetos a sus licencias.</p>
        <p>El Cliente conserva los derechos que tenga sobre su Contenido del Cliente. No usamos el nombre o las marcas del Cliente en materiales públicos sin autorización, salvo que el acuerdo comercial aplicable indique lo contrario.</p>
      </>
    ),
  },
  {
    id: "disponibilidad",
    title: "9. Disponibilidad, soporte y cambios",
    content: (
      <>
        <p>Trabajamos para mantener el Servicio disponible, pero no prometemos que funcione sin interrupciones, retrasos o errores. Puede haber mantenimiento programado, fallas de proveedores, problemas de conectividad o eventos fuera de nuestro control. Los niveles de servicio, soporte y tiempos de respuesta aplicables se definen en la propuesta o acuerdo comercial del Cliente.</p>
        <p>Antes de contratar un arrendamiento, el acuerdo comercial debe indicar el alcance del soporte, los respaldos, la recuperación y, cuando se pacten, los niveles de disponibilidad y sus compensaciones. El Cliente debe mantener las copias que le correspondan según ese acuerdo y configurar sus integraciones de forma responsable.</p>
      </>
    ),
  },
  {
    id: "pagos",
    title: "10. Planes, pagos y terminación",
    content: (
      <>
        <p>El Cliente pagará las tarifas, impuestos y cargos indicados en su propuesta, orden de compra o plan contratado. Los reembolsos y cambios de precio se rigen por el acuerdo comercial y la ley aplicable. Una falta de pago puede causar la suspensión del acceso, previo aviso y oportunidad de pago cuando corresponda.</p>
        <p>Cualquiera de las partes puede terminar el Servicio conforme al acuerdo comercial aplicable. Al terminar un arrendamiento, el Cliente debe dejar de usar la plataforma y puede solicitar la exportación de su información. El acuerdo comercial debe definir el plazo para solicitarla, su alcance, formato, asistencia y posibles costos, así como las condiciones de eliminación y conservación. En una venta, la terminación y los derechos de uso posteriores se rigen por el acuerdo comercial.</p>
      </>
    ),
  },
  {
    id: "garantias",
    title: "11. Garantías y responsabilidad",
    content: (
      <>
        <p>El Servicio se proporciona según su disponibilidad y conforme a la documentación aplicable. En la medida permitida por la ley, ImpulsaTEC excluye garantías implícitas de comerciabilidad, adecuación para un propósito particular, ausencia de infracción y disponibilidad continua.</p>
        <p>El Cliente es responsable de revisar los resultados de IA, de su contenido, de las confirmaciones realizadas por sus Usuarios autorizados y de los servicios externos que elija. Esto no excluye la responsabilidad de ImpulsaTEC por sus propios incumplimientos. Los límites de responsabilidad y sus excepciones, incluidas las relativas a confidencialidad y datos, se definirán en el acuerdo comercial y estarán sujetos a la ley aplicable.</p>
      </>
    ),
  },
  {
    id: "generales",
    title: "12. Disposiciones generales",
    content: (
      <>
        <p>Estas Condiciones, junto con la propuesta comercial, el plan contratado y cualquier acuerdo de tratamiento de datos aplicable, forman el acuerdo entre las partes. Si una disposición resulta inválida, las demás continuarán vigentes. El Cliente no puede transferir el acuerdo sin autorización escrita. ImpulsaTEC puede transferirlo como parte de una reorganización, fusión o transferencia de activos.</p>
        <p>Podemos modificar estas Condiciones publicando una nueva versión. Si el cambio es material, informaremos con anticipación razonable y el Cliente podrá consultar las opciones de terminación previstas en su acuerdo comercial y en la ley. El uso continuado no sustituye el consentimiento cuando este sea exigido por la ley o el acuerdo comercial.</p>
        <h3>Ley aplicable</h3>
        <p>El acuerdo comercial precisará la ley aplicable y el foro para las controversias. Para operaciones vinculadas con Nicaragua pueden ser aplicables sus leyes de protección de datos, comercio electrónico y ciberdelitos; para operaciones internacionales también pueden aplicar leyes de otras jurisdicciones y acuerdos internacionales pertinentes.</p>
        <p>La nacionalidad por sí sola no determina la legislación aplicable. La elección contractual no excluye las normas obligatorias que correspondan.</p>
      </>
    ),
  },
  {
    id: "contacto",
    title: "13. Contacto",
    content: (
      <p>Para preguntas sobre el Servicio o estas Condiciones, escribe a <a href="mailto:legal@impulsatec.com">legal@impulsatec.com</a>. ImpulsaTEC podrá enviar avisos operativos o legales al correo asociado con la cuenta del Cliente.</p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Servicio"
      title="Condiciones de servicio"
      intro="Estas condiciones establecen las reglas para usar Pulso como plataforma operativa multiempresa, incluyendo cuentas, seguridad compartida, integraciones, automatizaciones y funciones asistidas por IA."
      effectiveDate="1 de diciembre de 2026"
      sections={sections}
      otherDocument={{ href: "/privacy", label: "Ver política de privacidad" }}
    />
  );
}
