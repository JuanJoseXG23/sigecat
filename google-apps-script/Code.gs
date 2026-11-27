/* SIGECAT - alertas diarias de vencimiento. Compatible con Apps Script clásico.

   ANTES DE PEGAR ESTA VERSIÓN: los recordatorios del día se consultan con correo == 'Pendiente'
   y fecha <= hoy (queryPendingReminders_), lo que exige el índice compuesto de Firestore
   recordatorios (correo ASC, fecha ASC) de firestore.indexes.json. Publíquelo y espere a que la
   consola de Firebase lo muestre como "Habilitado"; si se pega antes, la consulta falla con
   FAILED_PRECONDITION y no sale ningún recordatorio hasta que el índice esté listo. */
var TIME_ZONE = 'America/Bogota'

/* Las funciones que procesan colas cada 5 minutos toman el candado del script: si una ejecución
   anterior sigue en curso, la nueva no hace nada y el siguiente ciclo continúa. Así ninguna
   solicitud se envía dos veces. El candado es uno solo para todo el script, por eso se espera
   apenas un segundo: si otra cola lo tiene, se intenta en el próximo ciclo. */
function withScriptLock_(name, work) {
  var lock = LockService.getScriptLock()
  if (!lock.tryLock(1000)) {
    Logger.log(name + ': otra ejecución sigue en curso; se omite este ciclo.')
    return
  }
  try {
    work()
  } finally {
    lock.releaseLock()
  }
}

/* Cupo diario de correos de la cuenta (100 en cuentas personales de Google). Sin cupo, el bucle
   se corta sin tocar la solicitud: queda Pendiente y sale cuando el cupo se renueva. */
function hasMailQuota_(context) {
  if (MailApp.getRemainingDailyQuota() >= 1) return true
  Logger.log(
    context + ': se agotó el cupo diario de correos; lo pendiente queda para el próximo ciclo.',
  )
  return false
}

function setupDailyDeadlineAlerts() {
  var projectId = PropertiesService.getScriptProperties().getProperty('FIREBASE_PROJECT_ID')
  if (!projectId) throw new Error('Configura FIREBASE_PROJECT_ID antes de activar el envio.')
  deleteDeadlineAlertTriggers_()
  ScriptApp.newTrigger('sendDeadlineAlerts').timeBased().everyDays(1).atHour(8).create()
  ScriptApp.newTrigger('processEmailTestRequests').timeBased().everyMinutes(5).create()
  ScriptApp.newTrigger('processAssignmentNotifications').timeBased().everyMinutes(5).create()
  ScriptApp.newTrigger('processManagementInquiries').timeBased().everyMinutes(5).create()
  Logger.log('Alerta diaria creada correctamente.')
}

function disableDailyDeadlineAlerts() {
  deleteDeadlineAlertTriggers_()
}

/* Ejecuta esta función manualmente desde Apps Script para comprobar la configuración. */
function sendTestDeadlineAlert() {
  var recipient = Session.getEffectiveUser().getEmail()
  if (!recipient) {
    throw new Error('No se pudo identificar el correo de la cuenta que ejecuta el script.')
  }

  var configuration = getDocument_('configuracion/reglasNegocio') || {}
  MailApp.sendEmail({
    to: recipient,
    subject: 'SIGECAT: prueba de alertas por correo',
    body:
      'La prueba fue exitosa. El proceso de alertas de SIGECAT puede consultar Firestore y enviar correos desde esta cuenta. Alertas habilitadas: ' +
      (configuration.alertasCorreoHabilitadas === true ? 'si' : 'no') +
      '.',
  })
  Logger.log('Correo de prueba enviado a ' + recipient + '.')
}

function deleteDeadlineAlertTriggers_() {
  var triggers = ScriptApp.getProjectTriggers()
  for (var i = 0; i < triggers.length; i = i + 1) {
    if (
      triggers[i].getHandlerFunction() === 'sendDeadlineAlerts' ||
      triggers[i].getHandlerFunction() === 'processEmailTestRequests' ||
      triggers[i].getHandlerFunction() === 'processAssignmentNotifications' ||
      triggers[i].getHandlerFunction() === 'processManagementInquiries'
    ) {
      ScriptApp.deleteTrigger(triggers[i])
    }
  }
}

function processEmailTestRequests() {
  withScriptLock_('processEmailTestRequests', processEmailTestRequests_)
}

function processEmailTestRequests_() {
  var requests = queryPendingEmailTests_()
  for (var i = 0; i < requests.length; i = i + 1) {
    var request = requests[i]
    try {
      var emailOptions = {
        to: request.data.destinatarioCorreo,
        subject: 'SIGECAT: prueba de alertas por correo',
        body:
          'Hola ' +
          (request.data.destinatarioNombre || '') +
          '.\n\nEsta es una prueba solicitada desde la configuración de SIGECAT. Si recibes este mensaje, las alertas por correo están funcionando correctamente.',
      }
      if (
        request.data.solicitadoPorCorreo &&
        request.data.solicitadoPorCorreo !== request.data.destinatarioCorreo
      ) {
        emailOptions.cc = request.data.solicitadoPorCorreo
      }
      if (!hasMailQuota_('Pruebas de correo')) break
      MailApp.sendEmail(emailOptions)
      patchFields_('solicitudesPruebaCorreo/' + request.id, {
        estado: 'Enviado',
        fechaProcesamiento: new Date(),
      })
    } catch (error) {
      patchFields_('solicitudesPruebaCorreo/' + request.id, {
        estado: 'Error',
        detalleError: String(error),
        fechaProcesamiento: new Date(),
      })
    }
  }
}

/* Corre cada 5 minutos: correos de asignación y, en el mismo activador (así no hay que crear
   uno nuevo), los recordatorios del calendario que ya llegaron a su día. */
function processAssignmentNotifications() {
  withScriptLock_('processAssignmentNotifications', processAssignmentNotifications_)
}

function processAssignmentNotifications_() {
  try {
    processReminders_()
  } catch (error) {
    Logger.log('No fue posible procesar los recordatorios: ' + error)
  }
  var notifications = queryPendingAssignmentNotifications_()
  for (var i = 0; i < notifications.length; i = i + 1) {
    var notification = notifications[i]
    var data = notification.data
    var expedient = null
    try {
      // La solicitud solo trae identificadores; correo y contenido se leen de Firestore
      // para que nadie pueda usar la cuenta del script con datos inventados.
      if (!data.expedienteId || !data.destinatarioUid)
        throw new Error('Solicitud sin expediente o destinatario.')
      expedient = getDocument_('expedientes/' + data.expedienteId)
      if (!expedient) throw new Error('El expediente no existe.')
      if (
        !expedient.funcionarioAsignado ||
        expedient.funcionarioAsignado.uid !== data.destinatarioUid
      ) {
        patchFields_('notificacionesAsignacion/' + notification.id, {
          estado: 'Omitido',
          detalleError: 'El expediente ya no está asignado a este destinatario.',
          fechaProcesamiento: new Date(),
        })
        continue
      }
      var recipient = getDocument_('usuarios/' + data.destinatarioUid)
      if (!recipient || recipient.activo !== true || !recipient.correo)
        throw new Error('El destinatario no está activo o no tiene correo.')
      var applicant =
        expedient.solicitantes && expedient.solicitantes[0] ? expedient.solicitantes[0].nombre : ''
      var deadline = expedient.fechaLimite
        ? Utilities.formatDate(new Date(expedient.fechaLimite), TIME_ZONE, 'dd/MM/yyyy')
        : 'No registrada'
      var body =
        'Hola ' +
        (recipient.nombreCompleto || '') +
        ',\n\nTienes un nuevo expediente asignado.\n\nNúmero de expediente: ' +
        (expedient.numeroRadicado || '') +
        '\nTrámite: ' +
        (expedient.tipoTramite || 'No registrado') +
        '\nSolicitante: ' +
        (applicant || 'No registrado') +
        '\nFecha límite de respuesta: ' +
        deadline +
        '\n\nIngresa a SIGECAT para gestionarlo.'
      if (!hasMailQuota_('Correos de asignación')) break
      MailApp.sendEmail({
        to: recipient.correo,
        subject: 'SIGECAT: nuevo expediente asignado - ' + (expedient.numeroRadicado || ''),
        body: body,
      })
      patchFields_('notificacionesAsignacion/' + notification.id, {
        estado: 'Enviado',
        fechaProcesamiento: new Date(),
      })
      addHistory_(
        data.expedienteId,
        'Correo de asignación enviado',
        'A ' + (recipient.nombreCompleto || ''),
      )
    } catch (error) {
      patchFields_('notificacionesAsignacion/' + notification.id, {
        estado: 'Error',
        detalleError: String(error),
        fechaProcesamiento: new Date(),
      })
      if (expedient)
        addHistory_(data.expedienteId, 'Correo de asignación no enviado', String(error))
    }
  }
}

/* Preguntas de la jefatura al responsable de un expediente (colección consultasDireccion).
   La solicitud solo trae identificadores y el texto: el correo del destinatario y de quien
   pregunta se leen de Firestore. La respuesta llega directo a quien preguntó (replyTo). */
function processManagementInquiries() {
  withScriptLock_('processManagementInquiries', processManagementInquiries_)
}

function processManagementInquiries_() {
  var inquiries = queryPending_('consultasDireccion')
  var appUrl =
    PropertiesService.getScriptProperties().getProperty('APP_URL') ||
    'https://juanjosexg23.github.io/sigecat/'
  for (var i = 0; i < inquiries.length; i = i + 1) {
    var inquiry = inquiries[i]
    var data = inquiry.data
    var path = 'consultasDireccion/' + inquiry.id
    var expedient = null
    try {
      if (!data.expedienteId || !data.destinatarioUid || !data.solicitadoPor)
        throw new Error('Solicitud incompleta.')
      expedient = getDocument_('expedientes/' + data.expedienteId)
      if (!expedient) throw new Error('El expediente no existe.')
      if (
        !expedient.funcionarioAsignado ||
        expedient.funcionarioAsignado.uid !== data.destinatarioUid
      ) {
        patchFields_(path, {
          estado: 'Omitido',
          detalleError: 'El expediente ya no está asignado a este destinatario.',
          fechaProcesamiento: new Date(),
        })
        continue
      }
      var recipient = getDocument_('usuarios/' + data.destinatarioUid)
      if (!recipient || recipient.activo !== true || !recipient.correo)
        throw new Error('El destinatario no está activo o no tiene correo.')
      var requester = getDocument_('usuarios/' + data.solicitadoPor)
      if (!requester || requester.activo !== true || !requester.correo)
        throw new Error('Quien pregunta no está activo o no tiene correo.')

      var filing = expedient.numeroRadicado || data.expedienteId
      var applicant =
        expedient.solicitantes && expedient.solicitantes[0] ? expedient.solicitantes[0].nombre : ''
      var deadline = expedient.fechaLimite
        ? Utilities.formatDate(new Date(expedient.fechaLimite), TIME_ZONE, 'dd/MM/yyyy')
        : 'No registrada'
      var link = appUrl + '#/expedientes/' + data.expedienteId
      var question = String(data.pregunta || '')
      var body =
        'Hola ' +
        (recipient.nombreCompleto || '') +
        ',\n\n' +
        (requester.nombreCompleto || 'La dirección') +
        (requester.cargo ? ' (' + requester.cargo + ')' : '') +
        ' pregunta por el expediente ' +
        filing +
        ':\n\n"' +
        question +
        '"\n\nEstado actual: ' +
        (expedient.estado || 'Sin estado') +
        '\nTrámite: ' +
        (expedient.tipoTramite || 'No registrado') +
        '\nSolicitante: ' +
        (applicant || 'No registrado') +
        '\nFecha límite de respuesta: ' +
        deadline +
        '\n\nResponde a este correo para contestarle directamente.\nVer el expediente: ' +
        link
      if (!hasMailQuota_('Preguntas de la dirección')) break
      MailApp.sendEmail({
        to: recipient.correo,
        cc: requester.correo,
        replyTo: requester.correo,
        name: 'SIGECAT',
        subject:
          'SIGECAT: ' +
          (requester.nombreCompleto || 'La dirección') +
          ' pregunta por el radicado ' +
          filing,
        body: body,
      })
      // Deja la pregunta en el historial del expediente para que el equipo la vea.
      addHistory_(
        data.expedienteId,
        'Pregunta de la dirección',
        'A ' + (recipient.nombreCompleto || '') + ': ' + question,
        data.solicitadoPor,
      )
      patchFields_(path, { estado: 'Enviado', fechaProcesamiento: new Date() })
    } catch (error) {
      patchFields_(path, {
        estado: 'Error',
        detalleError: String(error),
        fechaProcesamiento: new Date(),
      })
      if (expedient)
        addHistory_(data.expedienteId, 'Pregunta de la dirección no enviada', String(error))
    }
  }
}

/* Recordatorios del calendario (colección recordatorios, uno por destinatario). Si lo creó otra
   persona, primero sale un aviso al asignarlo; el día del recordatorio, desde las 7 a. m., sale el
   recordatorio (también los de días pasados que quedaron pendientes). El correo del destinatario y
   de quien lo creó se leen de Firestore, no del recordatorio. */
var REMINDER_HOUR = 7

function processReminders_() {
  var now = new Date()
  var today = dateKey_(now)
  var appUrl =
    PropertiesService.getScriptProperties().getProperty('APP_URL') ||
    'https://juanjosexg23.github.io/sigecat/'
  var users = {}
  var userOf = function (uid) {
    if (!users.hasOwnProperty(uid)) users[uid] = getDocument_('usuarios/' + uid)
    return users[uid]
  }
  processReminderNotices_(today, appUrl, userOf)
  if (Number(Utilities.formatDate(now, TIME_ZONE, 'H')) < REMINDER_HOUR) return
  var reminders = queryPendingReminders_('correo', today)
  for (var i = 0; i < reminders.length; i = i + 1) {
    var reminder = reminders[i]
    var data = reminder.data
    if (!data.fecha || data.fecha > today) continue
    var path = 'recordatorios/' + reminder.id
    try {
      // Quien lo recibe ya lo marcó como hecho: no tiene sentido recordárselo.
      if (data.hecho === true) {
        patchFields_(path, {
          correo: 'Omitido',
          detalleCorreo: 'Marcado como hecho antes de su día.',
          fechaCorreo: new Date(),
        })
        continue
      }
      var recipient = userOf(data.destinatarioUid)
      if (!recipient || recipient.activo !== true || !recipient.correo) {
        patchFields_(path, {
          correo: 'Omitido',
          detalleCorreo: 'La persona no está activa o no tiene correo.',
          fechaCorreo: new Date(),
        })
        continue
      }
      var creator = userOf(data.creadoPor)
      var fromOther = data.creadoPor !== data.destinatarioUid
      var documents = data.documentos || []
      var lines = []
      for (var d = 0; d < documents.length; d = d + 1)
        lines.push('- ' + documents[d].nombre + ': ' + documents[d].url)
      var body =
        'Hola ' +
        (recipient.nombreCompleto || '') +
        ',\n\n' +
        (fromOther
          ? (creator && creator.nombreCompleto ? creator.nombreCompleto : 'SIGECAT') +
            ' te dejó este recordatorio para hoy:'
          : 'Este es tu recordatorio para hoy:') +
        '\n\n' +
        data.titulo +
        (data.descripcion ? '\n\n' + data.descripcion : '') +
        (lines.length ? '\n\nDocumentos:\n' + lines.join('\n') : '') +
        '\n\nVer en el calendario de SIGECAT: ' +
        appUrl +
        '#/calendario'
      var email = {
        to: recipient.correo,
        name: 'SIGECAT',
        subject: 'SIGECAT: recordatorio - ' + data.titulo,
        // Solo texto: el contenido lo escribe una persona y no se escapa como HTML.
        body: body,
      }
      if (fromOther && creator && creator.correo) email.replyTo = creator.correo
      if (!hasMailQuota_('Recordatorios')) break
      MailApp.sendEmail(email)
      patchFields_(path, { correo: 'Enviado', fechaCorreo: new Date() })
    } catch (error) {
      patchFields_(path, {
        correo: 'Error',
        detalleCorreo: String(error),
        fechaCorreo: new Date(),
      })
    }
  }
}

/* Aviso al asignar un recordatorio que creó otra persona (correoAviso = Pendiente). Sale en el
   siguiente ciclo de 5 minutos, a cualquier hora. Si el recordatorio ya es para hoy o pasó, no se
   envía: el correo del día lo cubre, y así no llegan dos seguidos. */
function processReminderNotices_(today, appUrl, userOf) {
  var notices = queryPendingReminders_('correoAviso')
  for (var i = 0; i < notices.length; i = i + 1) {
    var data = notices[i].data
    var path = 'recordatorios/' + notices[i].id
    try {
      if (!data.fecha || data.fecha <= today) {
        patchFields_(path, { correoAviso: 'Omitido', fechaAviso: new Date() })
        continue
      }
      var recipient = userOf(data.destinatarioUid)
      if (!recipient || recipient.activo !== true || !recipient.correo) {
        patchFields_(path, { correoAviso: 'Omitido', fechaAviso: new Date() })
        continue
      }
      var creator = userOf(data.creadoPor)
      var day = Utilities.formatDate(
        new Date(data.fecha + 'T12:00:00-05:00'),
        TIME_ZONE,
        'dd/MM/yyyy',
      )
      var documents = data.documentos || []
      var lines = []
      for (var d = 0; d < documents.length; d = d + 1)
        lines.push('- ' + documents[d].nombre + ': ' + documents[d].url)
      var email = {
        to: recipient.correo,
        name: 'SIGECAT',
        subject: 'SIGECAT: nuevo recordatorio para el ' + day + ' - ' + data.titulo,
        // Solo texto: el contenido lo escribe una persona y no se escapa como HTML.
        body:
          'Hola ' +
          (recipient.nombreCompleto || '') +
          ',\n\n' +
          (creator && creator.nombreCompleto ? creator.nombreCompleto : 'SIGECAT') +
          ' te asignó un recordatorio para el ' +
          day +
          ':\n\n' +
          data.titulo +
          (data.descripcion ? '\n\n' + data.descripcion : '') +
          (lines.length ? '\n\nDocumentos:\n' + lines.join('\n') : '') +
          '\n\nEse día, a primera hora, te llegará de nuevo este recordatorio.' +
          '\nVer en el calendario de SIGECAT: ' +
          appUrl +
          '#/calendario',
      }
      if (creator && creator.correo) email.replyTo = creator.correo
      if (!hasMailQuota_('Avisos de recordatorio')) break
      MailApp.sendEmail(email)
      patchFields_(path, { correoAviso: 'Enviado', fechaAviso: new Date() })
    } catch (error) {
      patchFields_(path, {
        correoAviso: 'Error',
        detalleAviso: String(error),
        fechaAviso: new Date(),
      })
    }
  }
}

/* Recordatorios con un correo pendiente: field es 'correo' (el del día) o 'correoAviso'.
   Para 'correo' solo trae los que ya llegaron a su día (fecha <= today, yyyy-MM-dd en Bogotá), así
   los de meses futuros no se leen cada 5 minutos. Esa consulta usa el índice compuesto
   recordatorios (correo ASC, fecha ASC): debe estar habilitado antes de pegar este Code.gs. */
function queryPendingReminders_(field, today) {
  var pending = {
    fieldFilter: {
      field: { fieldPath: field },
      op: 'EQUAL',
      value: { stringValue: 'Pendiente' },
    },
  }
  var where =
    field === 'correo'
      ? {
          compositeFilter: {
            op: 'AND',
            filters: [
              pending,
              {
                fieldFilter: {
                  field: { fieldPath: 'fecha' },
                  op: 'LESS_THAN_OR_EQUAL',
                  value: { stringValue: today },
                },
              },
            ],
          },
        }
      : pending
  var response = firestoreRequest_('/documents:runQuery', 'post', {
    structuredQuery: {
      from: [{ collectionId: 'recordatorios' }],
      where: where,
    },
  })
  var results = []
  for (var i = 0; i < response.length; i = i + 1) {
    if (response[i].document) {
      var document = response[i].document
      results.push({
        id: document.name.split('/').pop(),
        data: decodeFields_(document.fields || {}),
      })
    }
  }
  return results
}

function queryPending_(collectionId) {
  var response = firestoreRequest_('/documents:runQuery', 'post', {
    structuredQuery: {
      from: [{ collectionId: collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'estado' },
          op: 'EQUAL',
          value: { stringValue: 'Pendiente' },
        },
      },
    },
  })
  var results = []
  for (var i = 0; i < response.length; i = i + 1) {
    if (response[i].document) {
      var document = response[i].document
      results.push({
        id: document.name.split('/').pop(),
        data: decodeFields_(document.fields || {}),
      })
    }
  }
  return results
}

function sendDeadlineAlerts() {
  var configuration = getDocument_('configuracion/reglasNegocio') || {}
  if (configuration.alertasCorreoHabilitadas !== true) {
    Logger.log('Las alertas por correo estan desactivadas desde SIGECAT.')
    return
  }

  var threshold = Number(configuration.umbralProximoVencer || 3)
  var holidayMap = {}
  var holidayList = configuration.diasFestivos || []
  for (var h = 0; h < holidayList.length; h = h + 1) holidayMap[holidayList[h]] = true

  var users = {}
  var expedients = queryActiveExpedients_()
  for (var i = 0; i < expedients.length; i = i + 1) {
    // false: se agotó el cupo de correos; las alertas que faltan salen mañana.
    if (sendDeadlineAlertForExpedient_(expedients[i], threshold, holidayMap, users) === false) break
  }
}

function sendDeadlineAlertForExpedient_(expedient, threshold, holidayMap, users) {
  var data = expedient.data
  var official = data.funcionarioAsignado
  if (!data.fechaLimite || !official || !official.uid) return

  var remaining = remainingBusinessDays_(data.fechaLimite, new Date(), holidayMap)
  if (remaining < 0 || remaining > threshold) return

  var deadlineKey = dateKey_(new Date(data.fechaLimite))
  var alertKey = official.uid + '|' + deadlineKey
  if (data.ultimaAlertaVencimiento && data.ultimaAlertaVencimiento.clave === alertKey) return

  if (!users.hasOwnProperty(official.uid))
    users[official.uid] = getDocument_('usuarios/' + official.uid)
  var recipient = users[official.uid]
  if (
    !recipient ||
    recipient.activo !== true ||
    recipient.recibeAlertasVencimiento !== true ||
    !recipient.correo
  )
    return

  var filing = data.numeroRadicado || expedient.id
  var deadline = Utilities.formatDate(new Date(data.fechaLimite), TIME_ZONE, 'dd/MM/yyyy')
  var label =
    remaining === 0
      ? 'vence hoy'
      : 'vence en ' +
        remaining +
        ' dia' +
        (remaining === 1 ? '' : 's') +
        ' habil' +
        (remaining === 1 ? '' : 'es')
  var subject = 'SIGECAT: el radicado ' + filing + ' ' + label
  var body =
    'Hola ' +
    (official.nombreCompleto || '') +
    ',\n\nEl expediente ' +
    filing +
    (data.tipoTramite ? ' (' + data.tipoTramite + ')' : '') +
    ' ' +
    label +
    '.\nLa fecha limite de respuesta es ' +
    deadline +
    '.\n\nIngresa a SIGECAT para gestionar la respuesta.'

  if (!hasMailQuota_('Alertas de vencimiento')) return false
  try {
    MailApp.sendEmail({
      to: recipient.correo,
      subject: subject,
      // Solo texto: meter los datos del expediente en HTML sin escaparlos podría romper el correo.
      body: body,
    })
    patchDocument_(expedient.id, {
      ultimaAlertaVencimiento: { clave: alertKey, fecha: new Date() },
    })
    addHistory_(
      expedient.id,
      'Alerta de vencimiento enviada',
      'A ' + (official.nombreCompleto || '') + ': ' + label + ' (' + deadline + ').',
    )
    Logger.log('Alerta enviada para ' + filing + ' a ' + recipient.correo + '.')
  } catch (error) {
    Logger.log('No fue posible enviar la alerta del expediente ' + expedient.id + ': ' + error)
  }
}

function queryActiveExpedients_() {
  var response = firestoreRequest_('/documents:runQuery', 'post', {
    structuredQuery: {
      from: [{ collectionId: 'expedientes' }],
      where: {
        fieldFilter: { field: { fieldPath: 'activo' }, op: 'EQUAL', value: { booleanValue: true } },
      },
    },
  })
  var results = []
  for (var i = 0; i < response.length; i = i + 1) {
    if (response[i].document) {
      var document = response[i].document
      results.push({
        id: document.name.split('/').pop(),
        data: decodeFields_(document.fields || {}),
      })
    }
  }
  return results
}

function queryPendingEmailTests_() {
  var response = firestoreRequest_('/documents:runQuery', 'post', {
    structuredQuery: {
      from: [{ collectionId: 'solicitudesPruebaCorreo' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'estado' },
          op: 'EQUAL',
          value: { stringValue: 'Pendiente' },
        },
      },
    },
  })
  var results = []
  for (var i = 0; i < response.length; i = i + 1) {
    if (response[i].document) {
      var document = response[i].document
      results.push({
        id: document.name.split('/').pop(),
        data: decodeFields_(document.fields || {}),
      })
    }
  }
  return results
}

function queryPendingAssignmentNotifications_() {
  var response = firestoreRequest_('/documents:runQuery', 'post', {
    structuredQuery: {
      from: [{ collectionId: 'notificacionesAsignacion' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'estado' },
          op: 'EQUAL',
          value: { stringValue: 'Pendiente' },
        },
      },
    },
  })
  var results = []
  for (var i = 0; i < response.length; i = i + 1) {
    if (response[i].document) {
      var document = response[i].document
      results.push({
        id: document.name.split('/').pop(),
        data: decodeFields_(document.fields || {}),
      })
    }
  }
  return results
}

/* Deja constancia en el historial del expediente (por defecto como acción automática del
   sistema). Si falla, no interrumpe el envío: el correo ya salió o ya se registró el error. */
function addHistory_(expedientId, action, detail, userId) {
  if (!expedientId) return
  try {
    firestoreRequest_('/documents/expedientes/' + expedientId + '/historial', 'post', {
      fields: {
        usuario: encodeValue_(userId || 'sistema'),
        accion: encodeValue_(action),
        detalle: encodeValue_(detail || ''),
        fecha: encodeValue_(new Date()),
      },
    })
  } catch (error) {
    Logger.log('No se pudo escribir el historial de ' + expedientId + ': ' + error)
  }
}

function getDocument_(path) {
  var response = firestoreRequest_('/documents/' + path, 'get')
  return response ? decodeFields_(response.fields || {}) : null
}

function patchDocument_(id, values) {
  var fields = {}
  var keys = Object.keys(values)
  for (var i = 0; i < keys.length; i = i + 1) fields[keys[i]] = encodeValue_(values[keys[i]])
  firestoreRequest_(
    '/documents/expedientes/' + id + '?updateMask.fieldPaths=ultimaAlertaVencimiento',
    'patch',
    { fields: fields },
  )
}

function patchFields_(path, values) {
  var fields = {}
  var keys = Object.keys(values)
  var masks = []
  for (var i = 0; i < keys.length; i = i + 1) {
    fields[keys[i]] = encodeValue_(values[keys[i]])
    masks.push('updateMask.fieldPaths=' + keys[i])
  }
  firestoreRequest_('/documents/' + path + '?' + masks.join('&'), 'patch', { fields: fields })
}

function firestoreRequest_(path, method, payload) {
  var projectId = PropertiesService.getScriptProperties().getProperty('FIREBASE_PROJECT_ID')
  var url =
    'https://firestore.googleapis.com/v1/projects/' + projectId + '/databases/(default)' + path
  var options = {
    method: method,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  }
  if (payload) options.payload = JSON.stringify(payload)
  var response = UrlFetchApp.fetch(url, options)
  var status = response.getResponseCode()
  if (status === 404 && method === 'get') return null
  if (status < 200 || status >= 300)
    throw new Error('Firestore ' + status + ': ' + response.getContentText())
  var text = response.getContentText()
  return text ? JSON.parse(text) : null
}

function decodeFields_(fields) {
  var result = {}
  var keys = Object.keys(fields)
  for (var i = 0; i < keys.length; i = i + 1) result[keys[i]] = decodeValue_(fields[keys[i]])
  return result
}

function decodeValue_(value) {
  if ('stringValue' in value) return value.stringValue
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return value.doubleValue
  if ('booleanValue' in value) return value.booleanValue
  if ('timestampValue' in value) return value.timestampValue
  if ('mapValue' in value) return decodeFields_(value.mapValue.fields || {})
  if ('arrayValue' in value) {
    var values = value.arrayValue.values || []
    var result = []
    for (var i = 0; i < values.length; i = i + 1) result.push(decodeValue_(values[i]))
    return result
  }
  return null
}

function encodeValue_(value) {
  if (value instanceof Date) return { timestampValue: value.toISOString() }
  if (Object.prototype.toString.call(value) === '[object Array]') {
    var encoded = []
    for (var i = 0; i < value.length; i = i + 1) encoded.push(encodeValue_(value[i]))
    return { arrayValue: { values: encoded } }
  }
  if (value && typeof value === 'object') {
    var fields = {}
    var keys = Object.keys(value)
    for (var j = 0; j < keys.length; j = j + 1) fields[keys[j]] = encodeValue_(value[keys[j]])
    return { mapValue: { fields: fields } }
  }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (typeof value === 'number') return { doubleValue: value }
  return { stringValue: String(value) }
}

function dateKey_(date) {
  return Utilities.formatDate(date, TIME_ZONE, 'yyyy-MM-dd')
}

/* Acepta Date o la hora en texto que devuelve la API REST (fechaLimite llega como
   "2026-04-10T05:00:00Z"): Utilities.formatDate solo recibe Date. */
function dateAtStart_(date) {
  return new Date(dateKey_(new Date(date)) + 'T00:00:00-05:00')
}

function remainingBusinessDays_(deadline, today, holidayMap) {
  var target = dateAtStart_(deadline)
  var cursor = dateAtStart_(today)
  var direction = target.getTime() >= cursor.getTime() ? 1 : -1
  var days = 0
  while (cursor.getTime() !== target.getTime()) {
    cursor.setDate(cursor.getDate() + direction)
    var weekday = cursor.getDay()
    if (weekday !== 0 && weekday !== 6 && !isHoliday_(dateKey_(cursor), holidayMap))
      days += direction
  }
  return days
}

/* Festivos nacionales de Colombia (Ley 51 de 1983). Repite src/lib/colombian-holidays.ts:
   si cambia uno, debe cambiar el otro. holidayMap trae los dias adicionales de SIGECAT. */
function isHoliday_(key, holidayMap) {
  return holidayMap[key] === true || colombianHolidays_(Number(key.slice(0, 4)))[key] === true
}

var colombianHolidayCache_ = {}

function colombianHolidays_(year) {
  if (colombianHolidayCache_[year]) return colombianHolidayCache_[year]

  function utc(month, day) {
    return new Date(Date.UTC(year, month - 1, day))
  }
  function plus(date, days) {
    return new Date(date.getTime() + days * 86400000)
  }
  function monday(date) {
    return plus(date, (8 - date.getUTCDay()) % 7)
  }

  // Domingo de Pascua (algoritmo de Meeus/Jones/Butcher).
  var a = year % 19
  var b = Math.floor(year / 100)
  var c = year % 100
  var d = Math.floor(b / 4)
  var e = b % 4
  var f = Math.floor((b + 8) / 25)
  var g = Math.floor((b - f + 1) / 3)
  var h = (19 * a + b - d - g + 15) % 30
  var i = Math.floor(c / 4)
  var k = c % 4
  var l = (32 + 2 * e + 2 * i - h - k) % 7
  var m = Math.floor((a + 11 * h + 22 * l) / 451)
  var easter = utc(Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1)

  var dates = [
    utc(1, 1),
    utc(5, 1),
    utc(7, 20),
    utc(8, 7),
    utc(12, 8),
    utc(12, 25),
    monday(utc(1, 6)),
    monday(utc(3, 19)),
    monday(utc(6, 29)),
    monday(utc(8, 15)),
    monday(utc(10, 12)),
    monday(utc(11, 1)),
    monday(utc(11, 11)),
    plus(easter, -3),
    plus(easter, -2),
    monday(plus(easter, 39)),
    monday(plus(easter, 60)),
    monday(plus(easter, 68)),
  ]
  var map = {}
  for (var n = 0; n < dates.length; n = n + 1) map[dates[n].toISOString().slice(0, 10)] = true
  colombianHolidayCache_[year] = map
  return map
}

/*
 * Copias de seguridad: cada noche guarda en Drive (carpeta "SIGECAT copias de seguridad" de la
 * cuenta de Google que ejecuta el script) todos los documentos de Firestore, comprimidos, y manda
 * a la papelera las copias de más de BACKUP_RETENTION_DAYS días. Usa DriveApp, que no necesita
 * habilitar APIs en Google Cloud; el script solo crea y manda a la papelera sus propios archivos
 * "sigecat-*.json.gz" de esa carpeta. Se restauran con scripts/restore-backup.ts
 * (docs/EMERGENCIA-recuperacion.md). Cada copia lee todos los documentos: cuenta para la cuota.
 */
var BACKUP_COLLECTIONS = [
  'usuarios',
  'directorioUsuarios',
  'expedientes',
  'historial',
  'analisisIA',
  'mensajes',
  'radicados',
  'radicadosEntrada',
  'tiposTramite',
  'configuracion',
  'tareas',
  'notificacionesAsignacion',
  'consultasDireccion',
  'solicitudesPruebaCorreo',
  'recordatorios',
  'aportesIA',
  'manualIA',
]
/* Subcolecciones: expedientes/x/historial/y, expedientes/x/analisisIA/y y
   expedientes/x/analisisIA/y/mensajes/z. Se piden como grupo de colecciones (allDescendants). */
var BACKUP_SUBCOLLECTIONS = ['historial', 'analisisIA', 'mensajes']
var BACKUP_FOLDER_NAME = 'SIGECAT copias de seguridad'
var BACKUP_RETENTION_DAYS = 30

function setupDailyBackup() {
  var projectId = PropertiesService.getScriptProperties().getProperty('FIREBASE_PROJECT_ID')
  if (!projectId) throw new Error('Configura FIREBASE_PROJECT_ID antes de activar las copias.')
  deleteBackupTriggers_()
  ScriptApp.newTrigger('backupFirestore').timeBased().everyDays(1).atHour(2).create()
  Logger.log('Copia diaria programada entre las 02:00 y las 03:00.')
}

function disableDailyBackup() {
  deleteBackupTriggers_()
}

function deleteBackupTriggers_() {
  var triggers = ScriptApp.getProjectTriggers()
  for (var i = 0; i < triggers.length; i = i + 1) {
    if (triggers[i].getHandlerFunction() === 'backupFirestore') ScriptApp.deleteTrigger(triggers[i])
  }
}

/* También se puede ejecutar a mano para sacar una copia en el momento. */
function backupFirestore() {
  var projectId = PropertiesService.getScriptProperties().getProperty('FIREBASE_PROJECT_ID')
  var documents = []
  var counts = {}
  for (var i = 0; i < BACKUP_COLLECTIONS.length; i = i + 1) {
    var collectionId = BACKUP_COLLECTIONS[i]
    // Las subcolecciones viven dentro de cada expediente: se piden como grupo de colecciones.
    var response = firestoreRequest_('/documents:runQuery', 'post', {
      structuredQuery: {
        from: [
          {
            collectionId: collectionId,
            allDescendants: BACKUP_SUBCOLLECTIONS.indexOf(collectionId) !== -1,
          },
        ],
      },
    })
    counts[collectionId] = 0
    for (var j = 0; j < response.length; j = j + 1) {
      var document = response[j].document
      if (!document) continue
      documents.push({
        name: document.name,
        fields: document.fields || {},
        updateTime: document.updateTime,
      })
      counts[collectionId] = counts[collectionId] + 1
    }
  }
  var createdAt = new Date()
  var fileName =
    'sigecat-' + Utilities.formatDate(createdAt, TIME_ZONE, 'yyyy-MM-dd_HHmm') + '.json.gz'
  var content = JSON.stringify({
    proyecto: projectId,
    fecha: createdAt.toISOString(),
    colecciones: counts,
    documentos: documents,
  })
  var blob = Utilities.gzip(Utilities.newBlob(content, 'application/json'), fileName)
  var folder = getBackupFolder_()
  folder.createFile(blob)
  var trashed = trashOldBackups_(folder, createdAt)
  Logger.log(
    'Copia ' +
      fileName +
      ': ' +
      documents.length +
      ' documentos ' +
      JSON.stringify(counts) +
      '. Copias antiguas a la papelera: ' +
      trashed +
      '.',
  )
}

function getBackupFolder_() {
  var properties = PropertiesService.getScriptProperties()
  var folderId = properties.getProperty('BACKUP_FOLDER_ID')
  if (folderId) {
    try {
      var saved = DriveApp.getFolderById(folderId)
      if (!saved.isTrashed()) return saved
    } catch (error) {
      // La carpeta ya no existe: se busca por nombre o se crea de nuevo.
    }
  }
  var folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME)
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(BACKUP_FOLDER_NAME)
  properties.setProperty('BACKUP_FOLDER_ID', folder.getId())
  return folder
}

/* Manda a la papelera de Drive (no borra) las copias de más de BACKUP_RETENTION_DAYS días. */
function trashOldBackups_(folder, now) {
  var limit = new Date(now.getTime() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000)
  var files = folder.getFiles()
  var trashed = 0
  while (files.hasNext()) {
    var file = files.next()
    // Solo las copias del propio script, nunca otros archivos que alguien deje en la carpeta.
    if (!/^sigecat-.*\.json\.gz$/.test(file.getName())) continue
    if (file.getDateCreated() >= limit) continue
    file.setTrashed(true)
    trashed = trashed + 1
  }
  return trashed
}
