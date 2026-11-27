import { readFileSync } from 'node:fs'
import { after, before, beforeEach, test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  getCountFromServer,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'

/**
 * Reglas de firestore.rules contra el emulador (proyecto de prueba, nunca el real):
 * npm run test:rules
 */
let env: RulesTestEnvironment

const users = {
  admin: { rol: 'Administrador', dependencia: 'catastro' },
  coordinator: { rol: 'Coordinador', dependencia: 'catastro' },
  director: { rol: 'Directivo' },
  viewer: { rol: 'Consulta' },
  ana: { rol: 'Funcionario', dependencia: 'catastro' },
  luis: { rol: 'Funcionario', dependencia: 'catastro' },
  tesoreria: { rol: 'Funcionario', dependencia: 'tesoreria' },
  inactive: { rol: 'Funcionario', dependencia: 'catastro', activo: false },
} as const

type UserKey = keyof typeof users

const as = (user: UserKey): Firestore => env.authenticatedContext(user).firestore()

/** Expediente activo de Ana (lo registró y lo tiene), en el que Luis participó antes. */
const anaExpedient = {
  id: 'e1',
  numeroRadicado: '20261000001',
  dependencia: 'catastro',
  estado: 'En respuesta',
  activo: true,
  creadoPor: 'ana',
  funcionarioAsignado: { uid: 'ana', nombreCompleto: 'Ana' },
  participantes: ['luis', 'ana'],
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-sigecat',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8181 },
  })
})

after(() => env.cleanup())

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    for (const [uid, data] of Object.entries(users)) {
      await setDoc(doc(db, 'usuarios', uid), { activo: true, ...data })
      // Copia del directorio, de donde salen los responsables asignables.
      await setDoc(doc(db, 'directorioUsuarios', uid), {
        uid,
        nombreCompleto: uid,
        rol: data.rol,
        activo: 'activo' in data ? data.activo : true,
      })
    }
    await setDoc(doc(db, 'expedientes/e1'), anaExpedient)
    await setDoc(doc(db, 'radicadosEntrada/20261000001'), { expedienteId: 'e1' })
    await setDoc(doc(db, 'expedientes/e2'), {
      ...anaExpedient,
      id: 'e2',
      numeroRadicado: '20261000002',
      creadoPor: 'tesoreria',
      dependencia: 'tesoreria',
      funcionarioAsignado: { uid: 'tesoreria', nombreCompleto: 'Teso' },
      participantes: ['tesoreria'],
    })
    await setDoc(doc(db, 'expedientes/e1/historial/h1'), { usuario: 'ana', accion: 'x' })
    await setDoc(doc(db, 'radicados/e1_20262000001'), { expedienteId: 'e1', numero: '20262000001' })
    await setDoc(doc(db, 'radicados/e2_20262000002'), { expedienteId: 'e2', numero: '20262000002' })
  })
})

const mine = (db: Firestore, uid: string) =>
  query(
    collection(db, 'expedientes'),
    where('participantes', 'array-contains', uid),
    where('activo', '==', true),
  )

test('el Funcionario ve solo los expedientes donde participa', async () => {
  await assertSucceeds(getDocs(mine(as('ana'), 'ana')))
  await assertSucceeds(getDoc(doc(as('ana'), 'expedientes/e1')))
  // Luis lo tuvo antes: lo sigue viendo.
  await assertSucceeds(getDoc(doc(as('luis'), 'expedientes/e1')))
  await assertFails(getDoc(doc(as('tesoreria'), 'expedientes/e1')))
  await assertFails(getDocs(collection(as('ana'), 'expedientes')))
  await assertFails(
    getDocs(query(collection(as('ana'), 'expedientes'), where('activo', '==', true))),
  )
})

test('los usuarios mayores y Consulta ven todo; una cuenta inactiva nada', async () => {
  for (const user of ['admin', 'coordinator', 'director', 'viewer'] as const)
    await assertSucceeds(getDocs(collection(as(user), 'expedientes')))
  await assertFails(getDoc(doc(as('inactive'), 'expedientes/e1')))
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'expedientes/e1')))
})

test('historial y radicados se ven como su expediente', async () => {
  await assertSucceeds(getDocs(collection(as('luis'), 'expedientes/e1/historial')))
  await assertFails(getDocs(collection(as('tesoreria'), 'expedientes/e1/historial')))
  const filingsOf = (db: Firestore, ids: string[]) =>
    getDocs(query(collection(db, 'radicados'), where('expedienteId', 'in', ids)))
  await assertSucceeds(filingsOf(as('ana'), ['e1']))
  await assertFails(filingsOf(as('ana'), ['e1', 'e2']))
  await assertFails(getDocs(collection(as('ana'), 'radicados')))
  await assertSucceeds(getDocs(collection(as('director'), 'radicados')))
})

/** Lote de creación como lo arma createExpedient. */
function createBatch(db: Firestore, overrides: Record<string, unknown> = {}, claim = true) {
  const data = {
    id: 'e9',
    numeroRadicado: '20261000009',
    dependencia: 'catastro',
    estado: 'Recibido',
    activo: true,
    creadoPor: 'ana',
    participantes: ['ana'],
    ...overrides,
  }
  const batch = writeBatch(db)
  batch.set(doc(db, 'expedientes/e9'), data)
  if (claim)
    batch.set(doc(db, 'radicadosEntrada', String(data.numeroRadicado)), { expedienteId: 'e9' })
  batch.set(doc(db, 'expedientes/e9/historial/h'), {
    usuario: data.creadoPor,
    accion: 'Creación',
    detalle: '',
    fecha: serverTimestamp(),
  })
  return batch.commit()
}

test('al registrar se exige área propia, participantes y radicado de entrada único', async () => {
  await assertSucceeds(createBatch(as('ana')))
})

test('no se registra sin reservar el radicado, con uno repetido ni en otra área', async () => {
  await assertFails(createBatch(as('ana'), {}, false))
  await assertFails(createBatch(as('ana'), { numeroRadicado: '20261000001' }))
  await assertFails(createBatch(as('ana'), { dependencia: 'tesoreria' }))
  await assertFails(createBatch(as('ana'), { dependencia: 'otra' }))
  await assertFails(createBatch(as('ana'), { participantes: [] }))
  await assertFails(
    createBatch(as('ana'), { funcionarioAsignado: { uid: 'luis', nombreCompleto: 'Luis' } }),
  )
  await assertFails(
    createBatch(as('director'), { creadoPor: 'director', participantes: ['director'] }),
  )
  // Un supervisor sí elige el área.
  await assertSucceeds(
    createBatch(as('coordinator'), {
      creadoPor: 'coordinator',
      participantes: ['coordinator'],
      dependencia: 'tesoreria',
    }),
  )
})

test('solo actúa el responsable actual; quien lo tuvo antes solo consulta', async () => {
  const update = (db: Firestore, uid: string, data: Record<string, unknown> = {}) =>
    updateDoc(doc(db, 'expedientes/e1'), {
      estado: 'Radicado de salida',
      participantes: arrayUnion(uid),
      ...data,
    })
  await assertSucceeds(update(as('ana'), 'ana'))
  await assertFails(update(as('luis'), 'luis'))
  await assertFails(update(as('tesoreria'), 'tesoreria'))
  await assertFails(update(as('director'), 'director'))
  await assertSucceeds(update(as('coordinator'), 'coordinator'))
})

test('participantes no se recorta y el área solo la cambian supervisores', async () => {
  const set = (db: Firestore, data: Record<string, unknown>) =>
    updateDoc(doc(db, 'expedientes/e1'), data)
  await assertFails(set(as('ana'), { participantes: ['ana'] }))
  await assertFails(set(as('ana'), { participantes: arrayUnion('ana'), dependencia: 'tesoreria' }))
  await assertFails(
    set(as('ana'), { participantes: arrayUnion('ana'), numeroRadicado: '20261000005' }),
  )
  // Reasignar exige incluir al nuevo responsable.
  await assertFails(
    set(as('ana'), {
      participantes: arrayUnion('ana'),
      funcionarioAsignado: { uid: 'tesoreria', nombreCompleto: 'Teso' },
    }),
  )
  await assertSucceeds(
    set(as('ana'), {
      participantes: arrayUnion('ana', 'tesoreria'),
      funcionarioAsignado: { uid: 'tesoreria', nombreCompleto: 'Teso' },
    }),
  )
  await assertSucceeds(
    set(as('coordinator'), { participantes: arrayUnion('coordinator'), dependencia: 'tesoreria' }),
  )
  await assertFails(
    set(as('coordinator'), { participantes: arrayUnion('coordinator'), dependencia: 'otra' }),
  )
})

test('corregir el radicado de entrada exige reservar el nuevo número', async () => {
  const correct = (claim: boolean) => {
    const db = as('coordinator')
    const batch = writeBatch(db)
    batch.update(doc(db, 'expedientes/e1'), {
      numeroRadicado: '20261000007',
      participantes: arrayUnion('coordinator'),
    })
    if (claim) batch.set(doc(db, 'radicadosEntrada/20261000007'), { expedienteId: 'e1' })
    batch.delete(doc(db, 'radicadosEntrada/20261000001'))
    return batch.commit()
  }
  await assertFails(correct(false))
  await assertSucceeds(correct(true))
})

test('el índice de radicados de entrada no se lista ni se falsea', async () => {
  await assertSucceeds(getDoc(doc(as('tesoreria'), 'radicadosEntrada/20261000001')))
  await assertFails(getDocs(collection(as('ana'), 'radicadosEntrada')))
  await assertFails(setDoc(doc(as('ana'), 'radicadosEntrada/20261000077'), { expedienteId: 'e1' }))
  await assertFails(deleteDoc(doc(as('ana'), 'radicadosEntrada/20261000001')))
})

/** Entrada de historial como la arma registerExpedientHistory. */
const historyEntry = (user: string, data: Record<string, unknown> = {}) => ({
  usuario: user,
  accion: 'Registró radicado de salida',
  detalle: '',
  fecha: serverTimestamp(),
  ...data,
})

/** Radicado como lo arma registerFiling, en el mismo lote que actualiza el expediente. */
function filingBatch(
  user: UserKey,
  filing: Record<string, unknown> = {},
  expedient: Record<string, unknown> | null = {},
) {
  const db = as(user)
  const batch = writeBatch(db)
  if (expedient)
    batch.update(doc(db, 'expedientes/e1'), {
      fechaActualizacion: serverTimestamp(),
      participantes: arrayUnion(user),
      ...expedient,
    })
  batch.set(doc(db, 'radicados/e1_20262000099'), {
    id: 'e1_20262000099',
    numero: '20262000099',
    fecha: '2026-10-02',
    tipo: 'Salida',
    expedienteId: 'e1',
    expedienteRadicado: '20261000001',
    solicitante: 'Pedro',
    responsable: 'Ana',
    estado: 'Archivo (Finalizado)',
    observaciones: 'Radicado 20262000099.',
    creadoEn: serverTimestamp(),
    ...filing,
  })
  return batch.commit()
}

test('solo escribe historial y radicados quien puede gestionar el expediente', async () => {
  const history = (user: UserKey) =>
    setDoc(doc(as(user), 'expedientes/e1/historial/n'), historyEntry(user))
  await assertSucceeds(history('ana'))
  await assertFails(history('luis'))
  await assertFails(history('tesoreria'))
  await assertSucceeds(filingBatch('ana'))
  await assertFails(filingBatch('luis'))
})

test('el historial lleva la hora del servidor y su forma exacta', async () => {
  const history = (data: Record<string, unknown>) =>
    setDoc(doc(as('ana'), 'expedientes/e1/historial/n'), historyEntry('ana', data))
  await assertFails(history({ fecha: new Date('2020-01-01') }))
  await assertFails(history({ extra: true }))
  await assertFails(history({ accion: 7 }))
  // La forma del Worker (sin orden) y la segunda entrada de un lote (con orden).
  await assertSucceeds(history({}))
  await assertSucceeds(
    setDoc(doc(as('ana'), 'expedientes/e1/historial/n2'), historyEntry('ana', { orden: 1 })),
  )
})

test('un radicado nuevo tiene forma fija y va junto con su expediente', async () => {
  // Suelto, sin escribir el expediente en el mismo lote.
  await assertFails(filingBatch('ana', {}, null))
  await assertFails(filingBatch('ana', { extra: true }))
  await assertFails(filingBatch('ana', { fecha: '02/10/2026' }))
  await assertFails(filingBatch('ana', { tipo: 'Otro' }))
  await assertFails(filingBatch('ana', { id: 'e1_otro' }))
  await assertFails(
    filingBatch('ana', { numero: '20261000001', fecha: '1999-01-01', creadoEn: new Date() }),
  )
  await assertSucceeds(filingBatch('ana', { fechaEnvio: '2026-10-03', registroTardio: true }))
})

test('un supervisor corrige un radicado copiando el registro anterior', async () => {
  const db = as('coordinator')
  await assertSucceeds(
    setDoc(doc(db, 'radicados/e1_20262000100'), {
      id: 'e1_20262000100',
      numero: '20262000100',
      fecha: '2026-10-02',
      tipo: 'Salida',
      expedienteId: 'e1',
      municipio: 'Girardota',
      creadoEn: new Date('2026-10-02'),
      editadoPor: 'coordinator',
    }),
  )
})

test('el aviso de asignación solo sale con la escritura que asigna', async () => {
  const notice = (user: UserKey, withExpedient: boolean) => {
    const db = as(user)
    const batch = writeBatch(db)
    if (withExpedient)
      batch.update(doc(db, 'expedientes/e1'), {
        funcionarioAsignado: { uid: 'luis', nombreCompleto: 'Luis' },
        fechaActualizacion: serverTimestamp(),
        participantes: arrayUnion(user, 'luis'),
      })
    batch.set(doc(db, 'notificacionesAsignacion/x'), {
      expedienteId: 'e1',
      destinatarioUid: withExpedient ? 'luis' : 'ana',
      solicitadoPor: user,
      estado: 'Pendiente',
      fechaSolicitud: serverTimestamp(),
    })
    return batch.commit()
  }
  await assertFails(notice('luis', false))
  await assertFails(notice('ana', false))
  await assertSucceeds(notice('ana', true))
})

test('el responsable es un usuario activo del directorio', async () => {
  const assign = (uid: string) =>
    updateDoc(doc(as('ana'), 'expedientes/e1'), {
      funcionarioAsignado: { uid, nombreCompleto: uid },
      participantes: arrayUnion('ana', uid),
    })
  await assertFails(assign('inventado'))
  await assertFails(assign('inactive'))
  await assertSucceeds(assign('luis'))
  await assertFails(
    createBatch(as('ana'), {
      funcionarioAsignado: { uid: 'inventado', nombreCompleto: 'X' },
      participantes: ['ana', 'inventado'],
    }),
  )
})

test('editar un expediente cuyo responsable quedó inactivo sigue funcionando', async () => {
  await env.withSecurityRulesDisabled((context) =>
    updateDoc(doc(context.firestore(), 'directorioUsuarios/ana'), { activo: false }),
  )
  // Ana ya no está activa en el directorio, pero el coordinador corrige otro dato.
  await assertSucceeds(
    updateDoc(doc(as('coordinator'), 'expedientes/e1'), {
      funcionarioAsignado: { uid: 'ana', nombreCompleto: 'Ana' },
      asunto: 'Corregido',
      participantes: arrayUnion('coordinator'),
    }),
  )
})

test('el Funcionario finaliza solo registrando un radicado nuevo', async () => {
  await env.withSecurityRulesDisabled((context) =>
    updateDoc(doc(context.firestore(), 'expedientes/e1'), {
      estado: 'Radicado de salida',
      numeroRadicadoActuacion: '20262000050',
    }),
  )
  const close = (user: UserKey, data: Record<string, unknown>) =>
    updateDoc(doc(as(user), 'expedientes/e1'), {
      estado: 'Archivo (Finalizado)',
      activo: false,
      participantes: arrayUnion(user),
      ...data,
    })
  await assertFails(close('ana', {}))
  await assertFails(close('ana', { numeroRadicadoActuacion: '20262000050' }))
  await assertFails(close('ana', { numeroRadicadoActuacion: '' }))
  await assertSucceeds(close('coordinator', {}))
})

test('el Funcionario finaliza con un radicado nuevo', async () => {
  await assertSucceeds(
    updateDoc(doc(as('ana'), 'expedientes/e1'), {
      estado: 'Archivo (Finalizado)',
      activo: false,
      numeroRadicadoActuacion: '20262000051',
      participantes: arrayUnion('ana'),
    }),
  )
})

test('sin actuación solo desde Asignado o En respuesta', async () => {
  await env.withSecurityRulesDisabled((context) =>
    updateDoc(doc(context.firestore(), 'expedientes/e1'), { estado: 'Radicado de salida' }),
  )
  const close = (user: UserKey) =>
    updateDoc(doc(as(user), 'expedientes/e1'), {
      estado: 'Sin actuación',
      activo: false,
      participantes: arrayUnion(user),
    })
  await assertFails(close('ana'))
  await assertSucceeds(close('coordinator'))
})

test('el Administrador no se quita su rol ni se desactiva', async () => {
  const self = (data: Record<string, unknown>) =>
    updateDoc(doc(as('admin'), 'usuarios/admin'), data)
  await assertFails(self({ rol: 'Funcionario' }))
  await assertFails(self({ activo: false }))
  await assertSucceeds(self({ nombreCompleto: 'Admin Nuevo', rol: 'Administrador' }))
  await assertSucceeds(updateDoc(doc(as('admin'), 'usuarios/ana'), { rol: 'Coordinador' }))
})

test('el lote completo del registro tardío cabe en el límite de accesos de las reglas', async () => {
  // Expediente + 8 entradas de historial + 2 radicados + aviso de asignación.
  const db = as('ana')
  const batch = writeBatch(db)
  batch.update(doc(db, 'expedientes/e1'), {
    estado: 'Archivo (Finalizado)',
    activo: false,
    numeroRadicadoActuacion: '20262000061',
    trasladoPorCompetencia: true,
    responsableExterno: 'Planeación',
    funcionarioAsignado: { uid: 'luis', nombreCompleto: 'Luis' },
    fechaActualizacion: serverTimestamp(),
    fechaCierre: serverTimestamp(),
    participantes: arrayUnion('ana', 'luis'),
  })
  for (let order = 0; order < 8; order += 1)
    batch.set(
      doc(db, `expedientes/e1/historial/t${order}`),
      historyEntry('ana', order ? { orden: order } : {}),
    )
  for (const [number, tipo] of [
    ['20262000060', 'Traslado'],
    ['20262000061', 'Salida'],
  ])
    batch.set(doc(db, `radicados/e1_${number}`), {
      id: `e1_${number}`,
      numero: number,
      fecha: '2026-10-02',
      tipo,
      expedienteId: 'e1',
      registroTardio: true,
      creadoEn: serverTimestamp(),
    })
  await assertSucceeds(batch.commit())
})

test('una nota la deja quien ve el expediente y es usuario operativo, aunque no lo gestione', async () => {
  const note = (user: UserKey, noteId = 'n1') =>
    setDoc(doc(as(user), `expedientes/e1/historial/${user}-${noteId}`), {
      usuario: user,
      accion: 'Nota',
      detalle: 'Se confirmó con la planilla de Archivo.',
      fecha: serverTimestamp(),
    })
  // Luis lo tuvo antes: no gestiona, pero sí aclara.
  for (const user of ['ana', 'luis', 'admin', 'coordinator'] as const)
    await assertSucceeds(note(user))
  await assertFails(note('tesoreria'))
  await assertFails(note('director'))
  await assertFails(note('viewer'))
  await assertFails(note('inactive'))
  // También en un expediente cerrado, que el Funcionario ya no puede gestionar.
  await env.withSecurityRulesDisabled((context) =>
    updateDoc(doc(context.firestore(), 'expedientes/e1'), {
      activo: false,
      estado: 'Archivo (Finalizado)',
    }),
  )
  await assertSucceeds(note('luis', 'n2'))
})

test('la nota tiene forma estricta y no se edita ni se borra', async () => {
  const note = (data: Record<string, unknown>) =>
    setDoc(doc(as('luis'), 'expedientes/e1/historial/n'), {
      usuario: 'luis',
      accion: 'Nota',
      detalle: 'Aclaración válida.',
      fecha: serverTimestamp(),
      ...data,
    })
  await assertFails(note({ usuario: 'ana' }))
  await assertFails(note({ accion: 'Corrigió radicado de entrada' }))
  await assertFails(note({ detalle: 'ok' }))
  await assertFails(note({ detalle: 'x'.repeat(1001) }))
  await assertFails(note({ fecha: new Date('2026-01-01') }))
  await assertFails(note({ extra: true }))
  await assertFails(
    setDoc(doc(as('luis'), 'expedientes/no-existe/historial/n'), {
      usuario: 'luis',
      accion: 'Nota',
      detalle: 'Aclaración válida.',
      fecha: serverTimestamp(),
    }),
  )
  await assertSucceeds(note({}))
  await assertFails(updateDoc(doc(as('luis'), 'expedientes/e1/historial/n'), { detalle: 'Otra.' }))
  await assertFails(deleteDoc(doc(as('admin'), 'expedientes/e1/historial/n')))
})

test('la copia del radicado de entrada en Radicación solo sigue al expediente', async () => {
  const filing = (db: Firestore, value: string) =>
    updateDoc(doc(db, 'radicados/e1_20262000001'), { expedienteRadicado: value })
  // Un supervisor corrige la entrada y, en el mismo lote, la copia del radicado.
  const admin = as('admin')
  const batch = writeBatch(admin)
  batch.update(doc(admin, 'expedientes/e1'), {
    numeroRadicado: '20261000077',
    participantes: arrayUnion('admin'),
  })
  batch.set(doc(admin, 'radicadosEntrada/20261000077'), { expedienteId: 'e1' })
  batch.delete(doc(admin, 'radicadosEntrada/20261000001'))
  batch.update(doc(admin, 'radicados/e1_20262000001'), { expedienteRadicado: '20261000077' })
  await assertSucceeds(batch.commit())
  // Otro número que no es el del expediente, o un Funcionario, no.
  await assertFails(filing(as('admin'), '20261000099'))
  await assertFails(filing(as('ana'), '20261000077'))
})

/** Recordatorio como lo arma createReminders. */
function reminder(db: Firestore, id: string, data: Record<string, unknown>) {
  return setDoc(doc(db, 'recordatorios', id), {
    id,
    grupo: 'g1',
    titulo: 'Reunión de seguimiento',
    fecha: '2026-10-20',
    destinatarioUid: 'ana',
    destinatarioNombre: 'Ana',
    creadoPor: 'ana',
    creadoPorNombre: 'Ana',
    documentos: [],
    correo: 'Pendiente',
    hecho: false,
    fechaCreacion: serverTimestamp(),
    ...data,
  })
}

test('cada quien se crea recordatorios; los supervisores también a otros', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    for (const uid of ['ana', 'luis', 'admin', 'coordinator', 'director'])
      await setDoc(doc(context.firestore(), 'directorioUsuarios', uid), { uid, activo: true })
  })
  await assertSucceeds(reminder(as('ana'), 'r1', {}))
  await assertFails(reminder(as('ana'), 'r2', { destinatarioUid: 'luis' }))
  await assertSucceeds(
    reminder(as('coordinator'), 'r3', { destinatarioUid: 'luis', creadoPor: 'coordinator' }),
  )
  await assertSucceeds(reminder(as('admin'), 'r4', { destinatarioUid: 'ana', creadoPor: 'admin' }))
  await assertSucceeds(
    reminder(as('director'), 'r5', { destinatarioUid: 'director', creadoPor: 'director' }),
  )
  // Para alguien que no existe, a nombre de otro, ya enviado, con campos de más o sin título.
  await assertFails(reminder(as('admin'), 'r6', { destinatarioUid: 'nadie', creadoPor: 'admin' }))
  await assertFails(reminder(as('ana'), 'r7', { creadoPor: 'luis' }))
  await assertFails(reminder(as('ana'), 'r8', { correo: 'Enviado' }))
  await assertSucceeds(
    reminder(as('admin'), 'r12', {
      destinatarioUid: 'luis',
      creadoPor: 'admin',
      correoAviso: 'Pendiente',
    }),
  )
  await assertFails(
    reminder(as('admin'), 'r13', {
      destinatarioUid: 'luis',
      creadoPor: 'admin',
      correoAviso: 'Enviado',
    }),
  )
  await assertFails(reminder(as('ana'), 'r9', { extra: true }))
  await assertFails(reminder(as('ana'), 'r10', { titulo: 'ok' }))
  await assertFails(
    reminder(as('inactive'), 'r11', { destinatarioUid: 'inactive', creadoPor: 'inactive' }),
  )
})

test('un recordatorio lo ven quien lo recibe, quien lo creó y los supervisores', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    await setDoc(doc(db, 'recordatorios/r1'), {
      destinatarioUid: 'ana',
      creadoPor: 'admin',
      titulo: 'Reunión',
      fecha: '2026-10-20',
      hecho: false,
    })
  })
  const mine = (db: Firestore, uid: string) =>
    getDocs(query(collection(db, 'recordatorios'), where('destinatarioUid', '==', uid)))
  await assertSucceeds(getDoc(doc(as('ana'), 'recordatorios/r1')))
  await assertSucceeds(mine(as('ana'), 'ana'))
  await assertSucceeds(mine(as('coordinator'), 'ana'))
  await assertFails(getDoc(doc(as('luis'), 'recordatorios/r1')))
  await assertFails(mine(as('luis'), 'ana'))
  // Quien lo recibe solo lo marca como hecho; no lo cambia ni lo borra.
  await assertSucceeds(updateDoc(doc(as('ana'), 'recordatorios/r1'), { hecho: true }))
  await assertFails(updateDoc(doc(as('ana'), 'recordatorios/r1'), { titulo: 'Otro' }))
  await assertFails(updateDoc(doc(as('admin'), 'recordatorios/r1'), { hecho: false }))
  await assertFails(deleteDoc(doc(as('ana'), 'recordatorios/r1')))
  await assertSucceeds(deleteDoc(doc(as('admin'), 'recordatorios/r1')))
})

test('sin responsable, solo quien lo registró lo gestiona', async () => {
  await env.withSecurityRulesDisabled((context) =>
    setDoc(doc(context.firestore(), 'expedientes/e3'), {
      ...anaExpedient,
      id: 'e3',
      funcionarioAsignado: null,
      participantes: ['ana'],
    }),
  )
  const update = (user: UserKey) =>
    updateDoc(doc(as(user), 'expedientes/e3'), {
      participantes: arrayUnion(user),
      estado: 'Asignado',
    })
  await assertFails(update('luis'))
  await assertSucceeds(update('ana'))
})

test('el directorio admite el área', async () => {
  const entry = {
    uid: 'ana',
    nombreCompleto: 'Ana',
    rol: 'Funcionario',
    activo: true,
    dependencia: 'catastro',
  }
  await assertSucceeds(setDoc(doc(as('admin'), 'directorioUsuarios/ana'), entry))
  await assertFails(setDoc(doc(as('admin'), 'directorioUsuarios/ana'), { ...entry, correo: 'x' }))
})

test('quien apoya la respuesta puede consultar el expediente, no gestionarlo', async () => {
  await assertSucceeds(
    updateDoc(doc(as('ana'), 'expedientes/e1'), {
      apoyosRespuesta: arrayUnion({
        dependencia: 'tesoreria',
        persona: 'Teso',
        personaUid: 'tesoreria',
      }),
      participantes: arrayUnion('ana', 'tesoreria'),
    }),
  )
  await assertSucceeds(getDoc(doc(as('tesoreria'), 'expedientes/e1')))
  await assertFails(
    updateDoc(doc(as('tesoreria'), 'expedientes/e1'), {
      estado: 'Archivo (Finalizado)',
      participantes: arrayUnion('tesoreria'),
    }),
  )
})

test('la clase de correspondencia es Externa o Interna', async () => {
  await assertSucceeds(createBatch(as('ana'), { clase: 'Interna', numeroRadicado: '2026-000009' }))
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'usuarios/ana'), { activo: true, ...users.ana })
  })
  await assertFails(createBatch(as('ana'), { clase: 'Otra' }))
})

test('solo los supervisores cambian la clase de correspondencia', async () => {
  const change = (db: Firestore) =>
    updateDoc(doc(db, 'expedientes/e1'), { clase: 'Interna', participantes: arrayUnion('ana') })
  await assertFails(change(as('ana')))
  await assertSucceeds(
    updateDoc(doc(as('coordinator'), 'expedientes/e1'), {
      clase: 'Interna',
      participantes: arrayUnion('coordinator'),
    }),
  )
  await assertFails(
    updateDoc(doc(as('coordinator'), 'expedientes/e1'), {
      clase: 'Otra',
      participantes: arrayUnion('coordinator'),
    }),
  )
})

/** Transferencia de e1 como la arma transferExpedient. */
function transferE1(db: Firestore, uid: string, transfer: Record<string, unknown> = {}) {
  return updateDoc(doc(db, 'expedientes/e1'), {
    estado: 'Transferido',
    activo: false,
    transferencia: {
      destino: 'Tesorería',
      dependenciaDestino: 'tesoreria',
      motivo: 'No es de Catastro',
      fecha: '2026-10-27',
      usuario: 'Ana',
      fechaRegistro: serverTimestamp(),
      ...transfer,
    },
    participantes: arrayUnion(uid),
  })
}

test('transfiere quien gestiona el expediente, con destino y motivo', async () => {
  await assertFails(transferE1(as('luis'), 'luis'))
  await assertFails(transferE1(as('director'), 'director'))
  await assertFails(transferE1(as('ana'), 'ana', { motivo: 'abcd' }))
  await assertFails(transferE1(as('ana'), 'ana', { destino: 'ab' }))
  await assertFails(
    updateDoc(doc(as('ana'), 'expedientes/e1'), {
      estado: 'Transferido',
      activo: false,
      participantes: arrayUnion('ana'),
    }),
  )
  await assertSucceeds(transferE1(as('ana'), 'ana'))
})

test('quien gestiona el expediente lo cierra como correspondencia sin actuación', async () => {
  const close = (user: UserKey, estado = 'Sin actuación') =>
    updateDoc(doc(as(user), 'expedientes/e1'), {
      estado,
      activo: false,
      participantes: arrayUnion(user),
    })
  await assertFails(close('luis'))
  await assertFails(close('ana', 'Archivado'))
  await assertSucceeds(close('ana'))
})

test('se transfiere también a mitad del traslado por competencia', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'expedientes/e1'), {
      estado: 'Generar radicado de traslado',
      trasladoPorCompetencia: true,
    })
  })
  await assertSucceeds(transferE1(as('ana'), 'ana'))
  let kept: unknown
  await env.withSecurityRulesDisabled(async (context) => {
    kept = (await getDoc(doc(context.firestore(), 'expedientes/e1'))).get('trasladoPorCompetencia')
  })
  if (kept !== true) throw new Error('Se perdió el traslado.')
})

test('la transferencia no se escribe sin cerrar ni se cambia después', async () => {
  await assertFails(
    updateDoc(doc(as('ana'), 'expedientes/e1'), {
      transferencia: { destino: 'Tesorería', motivo: 'No es de Catastro' },
      participantes: arrayUnion('ana'),
    }),
  )
  await assertSucceeds(transferE1(as('ana'), 'ana'))
  const changeReason = (db: Firestore, uid: string) =>
    updateDoc(doc(db, 'expedientes/e1'), {
      'transferencia.motivo': 'Otro motivo distinto',
      participantes: arrayUnion(uid),
    })
  await assertFails(changeReason(as('coordinator'), 'coordinator'))
  await assertSucceeds(changeReason(as('admin'), 'admin'))
})

test('el lote completo de la transferencia (expediente, historial y radicado) se acepta', async () => {
  const db = as('ana')
  const batch = writeBatch(db)
  batch.update(doc(db, 'expedientes/e1'), {
    estado: 'Transferido',
    activo: false,
    transferencia: {
      destino: 'Secretaría de Gobierno',
      motivo: 'No es de Catastro',
      fecha: '2026-10-27',
      numeroRadicado: '20262000077',
      fechaRadicado: '2026-10-27',
      usuario: 'Ana',
      fechaRegistro: serverTimestamp(),
    },
    fechaActualizacion: serverTimestamp(),
    participantes: arrayUnion('ana'),
  })
  batch.set(doc(db, 'expedientes/e1/historial/t1'), {
    usuario: 'ana',
    accion: 'Transfirió a otra dependencia',
    detalle: 'A Secretaría de Gobierno',
    fecha: serverTimestamp(),
  })
  batch.set(doc(db, 'radicados/e1_20262000077'), {
    id: 'e1_20262000077',
    numero: '20262000077',
    fecha: '2026-10-27',
    tipo: 'Transferencia',
    expedienteId: 'e1',
    estado: 'Transferido',
    creadoEn: serverTimestamp(),
  })
  await assertSucceeds(batch.commit())
})

test('un Funcionario edita un expediente anterior a la clase sin cambiarla', async () => {
  const edit = (clase: string) =>
    updateDoc(doc(as('ana'), 'expedientes/e1'), {
      clase,
      asunto: 'Nuevo asunto',
      participantes: arrayUnion('ana'),
    })
  await assertFails(edit('Interna'))
  await assertSucceeds(edit('Externa'))
})

test('al registrar no se escribe una transferencia', async () => {
  await assertFails(
    createBatch(as('ana'), { transferencia: { destino: 'Tesorería', motivo: 'Inventada' } }),
  )
})

/** Análisis como lo escribe el Worker con el token de quien lo pide. */
const analysis = (uid: string): Record<string, unknown> => ({
  resumen: 'Pide el paz y salvo predial.',
  tipoPeticion: 'Solicitud de documentos',
  pretensiones: ['Expedir paz y salvo'],
  terminoSugerido: { dias: 10, fundamento: 'Ley 1755 de 2015, art. 14 num. 1' },
  faltantes: [],
  alertas: [],
  borrador: 'Señor [NOMBRE]…',
  textoPeticion: 'Solicito el paz y salvo…',
  documentoNombre: 'peticion.pdf',
  modelo: 'claude-sonnet-5-5',
  versionManual: 0,
  uso: { entrada: 100, salida: 50, cache: 0 },
  solicitadoPor: { uid, nombreCompleto: uid },
  fecha: serverTimestamp(),
})

function analysisBatch(user: UserKey, data = analysis(user)) {
  const db = as(user)
  const batch = writeBatch(db)
  batch.set(doc(db, 'expedientes/e1/analisisIA/a9'), data)
  batch.set(doc(db, 'expedientes/e1/historial/ia9'), {
    usuario: user,
    accion: 'Análisis IA',
    detalle: 'Analizó «peticion.pdf»',
    fecha: serverTimestamp(),
  })
  return batch.commit()
}

async function seedAnalysis() {
  await env.withSecurityRulesDisabled((context) =>
    setDoc(doc(context.firestore(), 'expedientes/e1/analisisIA/a1'), {
      ...analysis('ana'),
      fecha: new Date(),
    }),
  )
}

test('el análisis IA lo crea quien gestiona y lo lee quien ve el expediente', async () => {
  await assertSucceeds(analysisBatch('ana'))
  await assertFails(analysisBatch('luis'))
  await assertFails(
    analysisBatch('ana', {
      ...analysis('ana'),
      solicitadoPor: { uid: 'luis', nombreCompleto: 'L' },
    }),
  )
  await assertFails(analysisBatch('ana', { ...analysis('ana'), extra: true }))
  await assertFails(analysisBatch('ana', { ...analysis('ana'), calificacion: { util: true } }))
  await assertSucceeds(getDocs(collection(as('director'), 'expedientes/e1/analisisIA')))
  await assertSucceeds(getDocs(collection(as('luis'), 'expedientes/e1/analisisIA')))
  await assertFails(getDocs(collection(as('tesoreria'), 'expedientes/e1/analisisIA')))
})

test('el análisis no se edita salvo una calificación propia y única', async () => {
  await seedAnalysis()
  const ref = (user: UserKey) => doc(as(user), 'expedientes/e1/analisisIA/a1')
  const rating = (uid: string) => ({
    util: false,
    comentario: 'Faltó el acuerdo.',
    uid,
    fecha: serverTimestamp(),
  })
  await assertFails(updateDoc(ref('ana'), { borrador: 'Otro' }))
  await assertFails(updateDoc(ref('ana'), { calificacion: rating('luis') }))
  await assertFails(updateDoc(ref('luis'), { calificacion: rating('luis') }))
  await assertSucceeds(updateDoc(ref('ana'), { calificacion: rating('ana') }))
  await assertFails(updateDoc(ref('ana'), { calificacion: { ...rating('ana'), util: true } }))
  await assertFails(deleteDoc(ref('admin')))
})

test('los mensajes del asistente solo se agregan', async () => {
  await seedAnalysis()
  const message = (user: UserKey, id: string, autor = 'Funcionario') =>
    setDoc(doc(as(user), `expedientes/e1/analisisIA/a1/mensajes/${id}`), {
      autor,
      texto: '¿Qué norma aplica?',
      uid: user,
      nombreCompleto: user,
      fecha: serverTimestamp(),
    })
  await assertSucceeds(message('ana', 'm1'))
  await assertSucceeds(message('ana', 'm2', 'Asistente'))
  await assertFails(message('ana', 'm3', 'Sistema'))
  await assertFails(message('luis', 'm4'))
  const ref = doc(as('ana'), 'expedientes/e1/analisisIA/a1/mensajes/m1')
  await assertFails(updateDoc(ref, { texto: 'Otra' }))
  await assertFails(deleteDoc(ref))
  await assertSucceeds(getDocs(collection(as('director'), 'expedientes/e1/analisisIA/a1/mensajes')))
  await assertFails(getDocs(collection(as('tesoreria'), 'expedientes/e1/analisisIA/a1/mensajes')))
})

const contribution = (uid: string, overrides: Record<string, unknown> = {}) => ({
  tipo: 'Plantilla',
  titulo: 'Paz y salvo predial',
  cuandoSeUsa: 'Cuando piden el paz y salvo.',
  contenido: 'Señor [NOMBRE], en atención a su solicitud…',
  estado: 'Pendiente',
  autor: { uid, nombreCompleto: uid },
  fecha: serverTimestamp(),
  ...overrides,
})

async function seedContribution(id: string, estado: string) {
  await env.withSecurityRulesDisabled((context) =>
    setDoc(doc(context.firestore(), `aportesIA/${id}`), {
      ...contribution('ana'),
      estado,
      fecha: new Date(),
    }),
  )
}

test('un aporte lo crea cualquier usuario operativo como Pendiente', async () => {
  let next = 0
  const create = (user: UserKey, data: Record<string, unknown>) =>
    setDoc(doc(as(user), `aportesIA/${user}-${next++}`), data)
  await assertSucceeds(create('ana', contribution('ana')))
  await assertSucceeds(create('coordinator', contribution('coordinator')))
  await assertFails(create('ana', contribution('ana', { estado: 'Aprobado' })))
  await assertFails(create('ana', contribution('luis')))
  await assertFails(create('director', contribution('director')))
  await assertFails(create('ana', contribution('ana', { titulo: 'Paz' })))
  await assertFails(create('ana', contribution('ana', { tipo: 'Chisme' })))
  await assertFails(create('ana', contribution('ana', { tipo: 'Correccion' })))
  await assertSucceeds(
    create(
      'ana',
      contribution('ana', { tipo: 'Correccion', expedienteId: 'e1', analisisId: 'a1' }),
    ),
  )
  await assertFails(
    create('ana', contribution('ana', { revision: { uid: 'admin', nombreCompleto: 'A' } })),
  )
})

test('solo el Administrador aprueba; el autor corrige lo devuelto', async () => {
  await seedContribution('p1', 'Pendiente')
  await seedContribution('d1', 'Devuelto')
  const ref = (user: UserKey, id: string) => doc(as(user), `aportesIA/${id}`)
  const review = { uid: 'admin', nombreCompleto: 'Admin', fecha: serverTimestamp() }
  await assertFails(updateDoc(ref('ana', 'p1'), { estado: 'Aprobado' }))
  await assertFails(updateDoc(ref('coordinator', 'p1'), { estado: 'Aprobado', revision: review }))
  await assertSucceeds(updateDoc(ref('admin', 'p1'), { estado: 'Aprobado', revision: review }))
  await assertFails(updateDoc(ref('ana', 'p1'), { contenido: 'Cambio después de aprobado…' }))
  await assertSucceeds(
    updateDoc(ref('ana', 'd1'), { estado: 'Pendiente', contenido: 'Texto corregido por Ana…' }),
  )
  await assertFails(updateDoc(ref('luis', 'd1'), { contenido: 'Texto de otra persona…' }))
  await assertFails(deleteDoc(ref('admin', 'p1')))
})

test('lo aprobado lo ven todos los operativos; lo pendiente, su autor y el Administrador', async () => {
  await seedContribution('p1', 'Pendiente')
  await seedContribution('ok', 'Aprobado')
  await assertSucceeds(getDoc(doc(as('ana'), 'aportesIA/p1')))
  await assertSucceeds(getDoc(doc(as('admin'), 'aportesIA/p1')))
  await assertFails(getDoc(doc(as('luis'), 'aportesIA/p1')))
  await assertSucceeds(getDoc(doc(as('luis'), 'aportesIA/ok')))
  await assertFails(getDoc(doc(as('viewer'), 'aportesIA/ok')))
  const approved = (user: UserKey) =>
    getDocs(query(collection(as(user), 'aportesIA'), where('estado', '==', 'Aprobado')))
  await assertSucceeds(approved('luis'))
  await assertFails(getDocs(collection(as('luis'), 'aportesIA')))
  await assertSucceeds(getDocs(collection(as('admin'), 'aportesIA')))
  await assertSucceeds(
    getDocs(query(collection(as('ana'), 'aportesIA'), where('autor.uid', '==', 'ana'))),
  )
})

test('el manual lo escribe solo el Administrador', async () => {
  const write = (user: UserKey) =>
    setDoc(doc(as(user), 'manualIA/parte-0'), { texto: 'Manual', version: 1 })
  await assertFails(write('ana'))
  await assertSucceeds(write('admin'))
  await assertSucceeds(getDoc(doc(as('ana'), 'manualIA/parte-0')))
  await assertFails(getDoc(doc(as('viewer'), 'manualIA/parte-0')))
  await assertFails(deleteDoc(doc(as('admin'), 'manualIA/parte-0')))
})

test('solo el Administrador cuenta los análisis de todos los expedientes', async () => {
  await seedAnalysis()
  const count = (user: UserKey) => getCountFromServer(collectionGroup(as(user), 'analisisIA'))
  await assertSucceeds(count('admin'))
  await assertFails(count('coordinator'))
  await assertFails(count('ana'))
})

test('una respuesta del asistente admite hasta 40.000 caracteres', async () => {
  await seedAnalysis()
  const message = (id: string, texto: string) =>
    setDoc(doc(as('ana'), `expedientes/e1/analisisIA/a1/mensajes/${id}`), {
      autor: 'Asistente',
      texto,
      uid: 'ana',
      nombreCompleto: 'Ana',
      fecha: serverTimestamp(),
    })
  await assertSucceeds(message('largo', 'x'.repeat(40_000)))
  await assertFails(message('demasiado', 'x'.repeat(40_001)))
})

test('un aporte puede limitarse a unos tipos de trámite', async () => {
  let next = 0
  const create = (overrides: Record<string, unknown>) =>
    setDoc(doc(as('ana'), `aportesIA/tipos-${next++}`), contribution('ana', overrides))
  await assertSucceeds(create({ tiposTramite: ['t1', 't2'] }))
  await assertFails(create({ tiposTramite: 't1' }))
  await assertFails(create({ tiposTramite: Array.from({ length: 31 }, (_, i) => `t${i}`) }))
})
