from decimal import Decimal

from django.db import models
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin, BaseUserManager
from django.utils import timezone
from django.db import transaction


# ══════════════════════════════════════════════════════════════════
#  CATÁLOGO DE PERMISOS DEL SISTEMA
#
#  Para agregar permisos de un nuevo módulo:
#  1. Agregá las tuplas acá abajo en la sección correspondiente
#  2. python manage.py makemigrations && migrate
#  3. Importá chequear_permiso() en el views_nuevo_modulo.py
# ══════════════════════════════════════════════════════════════════
PERMISOS_CHOICES = [
    # ── Módulo: Usuarios ──────────────────────────────────────────
    ('ver_usuarios',       'Ver lista de usuarios'),
    ('crear_usuarios',     'Crear usuarios'),
    ('editar_usuarios',    'Editar usuarios'),
    ('eliminar_usuarios',  'Eliminar usuarios'),
    ('gestionar_permisos', 'Gestionar permisos de otros usuarios'),
    ('ver_roles',          'Ver perfiles de permisos (paquetes que se asignan al crear un usuario)'),
    ('crear_roles',        'Crear perfiles de permisos'),
    ('editar_roles',       'Editar perfiles de permisos existentes'),
    ('eliminar_roles',     'Eliminar perfiles de permisos'),

    # ── Módulo: Empresa ──────────────────────────────────────────
    ('editar_empresa',     'Editar datos de la empresa'),

    # ── Módulo: Notificaciones ──────────────────────────────────────
    ('gestionar_notificaciones', 'Configurar reportes y alertas automáticas (mail/WhatsApp)'),

    # ── Módulo: Estadísticas ──────────────────────────────────────
    # Solo el panel "Resumen" (ganancia, pérdidas, posición financiera
    # neta, facturación) — dato sensible del dueño. Las demás páginas de
    # Estadísticas (Ventas, Compras, etc.) se rigen por el 'ver_' del
    # módulo correspondiente.
    ('ver_estadisticas', 'Ver el panel de Estadísticas (Resumen: ganancia, pérdidas, posición financiera)'),

    # ── Módulo: Cuentas de caja ───────────────────────────────────
    ('editar_cuentas',     'Cargar y editar cuentas de caja (tarjetas, billeteras, bancos)'),

    # ── Módulo: Recargos por medio de pago ─────────────────────────
    ('ver_recargos',       'Ver recargos configurados por medio de pago'),
    ('editar_recargos',    'Cargar y editar recargos por medio de pago'),

    # ── Módulo: Clientes ──────────────────────────────────────────
    ('ver_clientes',       'Ver lista de clientes'),
    ('crear_clientes',     'Crear clientes'),
    ('editar_clientes',    'Editar clientes'),
    ('eliminar_clientes',  'Eliminar clientes'),

    # ── Módulo: Proveedores ───────────────────────────────────────
    ('ver_proveedores',      'Ver lista de proveedores'),
    ('crear_proveedores',    'Crear proveedores'),
    ('editar_proveedores',   'Editar proveedores'),
    ('eliminar_proveedores', 'Eliminar proveedores'),

    # ── Módulo: Stock ─────────────────────────────────────────────
    ('ver_stock',            'Ver niveles de stock'),
    ('ajustar_stock',        'Realizar ajustes de stock'),

    # ── Módulo: Productos ────────────────────────────────────────
    ('ver_productos',          'Ver lista de productos'),
    ('crear_productos',        'Crear productos'),
    ('editar_productos',       'Editar productos'),
    ('eliminar_productos',     'Eliminar productos'),
    ('gestionar_categorias',   'Gestionar categorías y tipos de producto'),
    ('gestionar_listas_descuento', 'Gestionar listas de descuento'),
    ('gestionar_ofertas',      'Gestionar ofertas'),
    ('gestionar_paquetes',     'Gestionar paquetes (combos de productos)'),

    # ── Módulo: Compras ───────────────────────────────────────────────
    ('ver_compras',       'Ver historial de compras'),
    ('crear_compras',     'Crear nuevas compras'),
    ('editar_compras',    'Editar compras existentes'),   # ← NUEVO
    ('eliminar_compras',  'Eliminar compras'),            # ← NUEVO
    ('usar_factura_inicial', 'Usar la herramienta Factura inicial (solo genera un PDF, no toca stock ni caja)'),

    # ── Módulo: Ventas ───────────────────────────────────────────────
    ('ver_ventas',        'Ver historial de ventas'),
    ('crear_ventas',      'Crear nuevas ventas'),
    ('editar_ventas',     'Editar ventas existentes'),
    ('eliminar_ventas',   'Eliminar ventas'),
    ('registrar_devoluciones', 'Registrar devoluciones de venta'),

    # ── Módulo: Presupuestos ────────────────────────────────────────
    ('ver_presupuestos',      'Ver historial de presupuestos'),
    ('crear_presupuestos',    'Crear nuevos presupuestos'),
    ('eliminar_presupuestos', 'Eliminar presupuestos'),

    # ── Módulo: Pedidos del catálogo ──────────────────────────────
    ('ver_pedidos', 'Ver los pedidos hechos desde el catálogo público y convertirlos en venta'),

    # ── Módulo: Catálogo público ──────────────────────────────────
    ('editar_catalogo', 'Editar la configuración del catálogo público (portada, textos, plantilla)'),

    # ── Módulo: Balanza (etiquetas de peso/medida variable) ─────────
    ('ver_balanza',     'Ver etiquetas de balanza generadas'),
    ('crear_balanza',   'Generar etiquetas de balanza'),
    ('anular_balanza',  'Anular una etiqueta de balanza antes de venderse'),

    # ── Módulo: Caja ───────────────────────────────────────────────
    ('ver_caja',              'Ver balance y movimientos de caja'),
    ('cargar_movimientos_caja', 'Cargar movimientos manuales en caja'),
    ('abrir_cerrar_turno',    'Abrir y cerrar turnos de caja diaria'),
    ('reabrir_turno',         'Reabrir un turno de caja ya cerrado para corregirlo (avanzado)'),

    # ── Módulo: Transacciones (caja grande) ─────────────────────────
    ('ver_transacciones',     'Ver transacciones entre cuentas'),
    ('crear_transacciones',   'Crear transacciones entre cuentas'),
    ('anular_transacciones',  'Anular transacciones'),

    # ── Módulo: Ingresos y egresos ────────────────────────────────
    # (códigos sin cambiar a propósito: renombrarlos revocaría en
    # silencio el permiso de roles que ya lo tengan otorgado)
    ('ver_gastos',       'Ver historial de ingresos y egresos'),
    ('crear_gastos',     'Crear ingresos y egresos'),
    ('editar_gastos',    'Editar ingresos y egresos existentes'),
    ('eliminar_gastos',  'Eliminar ingresos y egresos'),

    # ── Módulo: Créditos y préstamos ──────────────────────────────
    ('ver_deudas',              'Ver créditos y préstamos'),
    ('crear_deudas',            'Crear créditos y préstamos'),
    ('editar_deudas',           'Editar créditos y préstamos existentes'),
    ('eliminar_deudas',         'Eliminar créditos y préstamos'),
    ('confirmar_cuotas_deuda',  'Confirmar el pago de una cuota'),

    # ── Módulo: Cuentas por cobrar (ventas en cuotas) ──────────────
    ('ver_cuentas_cobrar',        'Ver cuentas por cobrar'),
    ('crear_cuentas_cobrar',      'Crear cuentas por cobrar (carga inicial de clientes)'),
    ('editar_cuentas_cobrar',     'Editar notas de una cuenta por cobrar'),
    ('eliminar_cuentas_cobrar',   'Eliminar una cuenta por cobrar'),
    ('confirmar_cuotas_cobro',    'Confirmar el cobro de una cuota'),

    # ── Módulo: Cheques ────────────────────────────────────────────
    ('ver_cheques',        'Ver cheques'),
    ('crear_cheques',      'Crear cheques'),
    ('editar_cheques',     'Editar cheques existentes'),
    ('eliminar_cheques',   'Eliminar cheques'),
    ('confirmar_cheques',  'Confirmar o rechazar el cobro/pago de un cheque'),

    # ── Módulo: Bienes (patrimonio del negocio) ─────────────────────
    ('ver_bienes',       'Ver bienes del negocio (muebles, inmuebles, vehículos, etc.)'),
    ('crear_bienes',     'Cargar bienes nuevos'),
    ('editar_bienes',    'Editar bienes cargados'),
    ('eliminar_bienes',  'Eliminar bienes cargados'),

    # ── Módulo: Inversiones (plazos fijos) ─────────────────────────
    # No hay "editar": un plazo fijo no se modifica ni se cancela antes
    # de tiempo. Si se cargó mal, se elimina (borra también sus
    # movimientos de caja) y se vuelve a cargar.
    ('ver_inversiones',      'Ver inversiones (plazos fijos)'),
    ('crear_inversiones',    'Constituir plazos fijos (descuenta la plata de la cuenta)'),
    ('eliminar_inversiones', 'Eliminar plazos fijos cargados por error (revierte sus movimientos de caja)'),

    # ── Módulo: Notas (Anotador) ────────────────────────────────────
    ('ver_notas',            'Ver el anotador'),
    ('crear_notas',          'Crear notas'),
    ('editar_notas',         'Editar notas'),
    ('eliminar_notas',       'Eliminar notas'),
    ('crear_notas_privadas', 'Marcar notas propias como privadas'),

    # ── Módulo: Celulares (PIN/PUK + recordatorio de recargas) ──────
    ('ver_celulares',      'Ver los celulares y sus recargas'),
    ('crear_celulares',    'Cargar celulares y registrar recargas'),
    ('editar_celulares',   'Editar celulares y recargas existentes'),
    ('eliminar_celulares', 'Eliminar celulares y recargas'),
]

CODIGOS_PERMISOS = {codigo for codigo, _ in PERMISOS_CHOICES}

# Permisos que solo pueden ser otorgados por superusuarios
PERMISOS_RESTRINGIDOS = {
    'editar_empresa',
    'editar_cuentas',
    'editar_recargos',
    'gestionar_notificaciones',
    'editar_catalogo',
    'reabrir_turno',
    'ver_roles',
    'crear_roles',
    'editar_roles',
    'eliminar_roles',
}


# ══════════════════════════════════════════════════════════════════
#  HELPERS — rutas de archivos del personal
# ══════════════════════════════════════════════════════════════════

def _usuario_foto_path(instance, filename):
    import os
    ext    = os.path.splitext(filename)[1].lower()
    nombre = instance.username if instance.username else f'usuario_{instance.pk or "new"}'
    return f'personal/{nombre}/perfil{ext}'

def _usuario_doc_path(instance, filename):
    nombre = instance.usuario.username if instance.usuario_id else 'desconocido'
    return f'personal/{nombre}/documentos/{filename}'


# ══════════════════════════════════════════════════════════════════
#  MANAGER DE USUARIO
# ══════════════════════════════════════════════════════════════════

class UsuarioManager(BaseUserManager):
    def create_user(self, username, email=None, password=None, **extra_fields):
        if not username:
            raise ValueError('El nombre de usuario es obligatorio')
        email = self.normalize_email(email) if email else ''
        user  = self.model(username=username, email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, username, email=None, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('is_active', True)
        return self.create_user(username, email, password, **extra_fields)


# ══════════════════════════════════════════════════════════════════
#  ROL
# ══════════════════════════════════════════════════════════════════

class Rol(models.Model):
    nombre      = models.CharField(max_length=50, unique=True)
    descripcion = models.TextField(blank=True)
    permisos    = models.TextField(
        blank=True, default='',
        help_text='Códigos de permisos separados por coma.'
    )

    def __str__(self):
        return self.nombre

    def get_permisos(self):
        if not self.permisos:
            return set()
        return {p.strip() for p in self.permisos.split(',') if p.strip()}

    def set_permisos(self, lista_codigos):
        self.permisos = ','.join(sorted(lista_codigos))
        self.save()


# ══════════════════════════════════════════════════════════════════
#  USUARIO  (modelo principal — extiende AbstractBaseUser)
# ══════════════════════════════════════════════════════════════════

class Usuario(AbstractBaseUser, PermissionsMixin):

    # ── Credenciales del sistema ──────────────────────────────────
    username    = models.CharField(max_length=150, unique=True)
    email       = models.EmailField(blank=True, null=True)
    is_active   = models.BooleanField(default=True)
    is_staff    = models.BooleanField(default=False)
    date_joined = models.DateTimeField(default=timezone.now)
    rol         = models.ForeignKey(
        Rol, on_delete=models.SET_NULL, null=True, blank=True
    )

    # ── Identidad personal ────────────────────────────────────────
    first_name       = models.CharField('Nombre/s', max_length=150, blank=True, null=True)
    last_name        = models.CharField('Apellido/s', max_length=150, blank=True, null=True)
    dni              = models.CharField('DNI', max_length=20, blank=True, null=True)
    cuil             = models.CharField('CUIL', max_length=20, blank=True)
    fecha_nacimiento = models.DateField('Fecha de nacimiento', blank=True, null=True)

    GENERO_CHOICES = [
        ('masculino',  'Masculino'),
        ('femenino',   'Femenino'),
        ('no_binario', 'No binario'),
        ('otro',       'Otro'),
        ('nd',         'Prefiero no decir'),
    ]
    genero = models.CharField(max_length=15, choices=GENERO_CHOICES, blank=True)

    ESTADO_CIVIL_CHOICES = [
        ('soltero',    'Soltero/a'),
        ('casado',     'Casado/a'),
        ('divorciado', 'Divorciado/a'),
        ('viudo',      'Viudo/a'),
        ('union',      'Unión convivencial'),
        ('otro',       'Otro'),
    ]
    estado_civil   = models.CharField(max_length=15, choices=ESTADO_CIVIL_CHOICES, blank=True)
    tiene_hijos    = models.BooleanField('Tiene hijos', null=True, blank=True)
    cantidad_hijos = models.PositiveSmallIntegerField('Cantidad de hijos', default=0, null=True, blank=True)
    nacionalidad   = models.CharField(max_length=100, blank=True, default='Argentina')

    # ── Foto de perfil ────────────────────────────────────────────
    foto_perfil = models.ImageField(
        upload_to=_usuario_foto_path,
        blank=True, null=True,
        verbose_name='Foto de perfil'
    )

    # ── Contacto personal ─────────────────────────────────────────
    telefono_personal    = models.CharField(max_length=30, blank=True)
    telefono_alternativo = models.CharField(max_length=30, blank=True)
    email_personal       = models.EmailField('Email personal', blank=True)

    # ── Dirección personal ────────────────────────────────────────
    calle         = models.CharField(max_length=200, blank=True)
    numero        = models.CharField(max_length=20, blank=True)
    piso_depto    = models.CharField('Piso / Depto', max_length=50, blank=True)
    barrio        = models.CharField(max_length=100, blank=True)
    localidad     = models.CharField(max_length=100, blank=True)
    partido       = models.CharField('Partido / Municipio', max_length=100, blank=True)
    provincia     = models.CharField(max_length=100, blank=True)
    pais          = models.CharField(max_length=100, blank=True, default='Argentina')
    codigo_postal = models.CharField('Código postal', max_length=20, blank=True)

    # ── Datos laborales internos ──────────────────────────────────
    legajo        = models.CharField('Nº de legajo', max_length=30, blank=True)
    puesto        = models.CharField('Puesto / Cargo', max_length=150, blank=True)
    area          = models.CharField('Área / Departamento', max_length=100, blank=True)
    sucursal      = models.CharField('Sucursal / Sede', max_length=100, blank=True)
    fecha_ingreso = models.DateField('Fecha de ingreso', blank=True, null=True)
    fecha_egreso  = models.DateField(
        'Fecha de egreso', blank=True, null=True,
        help_text='Completar solo si el empleado se retiró.'
    )

    ESTADO_LABORAL_CHOICES = [
        ('activo',         'Activo'),
        ('licencia',       'En licencia'),
        ('suspendido',     'Suspendido'),
        ('egresado',       'Egresado / Desvinculado'),
        ('periodo_prueba', 'Período de prueba'),
    ]
    estado_laboral = models.CharField(
        max_length=20, choices=ESTADO_LABORAL_CHOICES,
        default='activo', blank=True
    )

    TIPO_CONTRATO_CHOICES = [
        ('indeterminado', 'Tiempo indeterminado'),
        ('determinado',   'Tiempo determinado'),
        ('pasantia',      'Pasantía'),
        ('eventual',      'Eventual / Temporario'),
        ('prestacion',    'Prestación de servicios (monotributista)'),
        ('otro',          'Otro'),
    ]
    tipo_contrato = models.CharField(max_length=20, choices=TIPO_CONTRATO_CHOICES, blank=True)

    MODALIDAD_CHOICES = [
        ('presencial', 'Presencial'),
        ('remoto',     'Remoto'),
        ('hibrido',    'Híbrido'),
    ]
    modalidad_trabajo = models.CharField(max_length=15, choices=MODALIDAD_CHOICES, blank=True)

    salario_bruto = models.DecimalField(max_digits=12, decimal_places=2, blank=True, null=True)
    banco         = models.CharField('Banco', max_length=100, blank=True)
    cbu           = models.CharField('CBU / CVU', max_length=30, blank=True)
    alias_cbu     = models.CharField('Alias CBU', max_length=50, blank=True)

    # ── Contacto de emergencia ────────────────────────────────────
    emergencia_nombre   = models.CharField('Nombre contacto emergencia', max_length=150, blank=True)
    emergencia_vinculo  = models.CharField(
        'Vínculo', max_length=80, blank=True,
        help_text='Ej: madre, cónyuge, hermano'
    )
    emergencia_telefono = models.CharField('Teléfono emergencia', max_length=30, blank=True)

    # ── Salud ─────────────────────────────────────────────────────
    grupo_sanguineo = models.CharField('Grupo sanguíneo', max_length=10, blank=True,
                          help_text='Ej: A+, O-, AB+')
    obra_social     = models.CharField('Obra social / Prepaga', max_length=150, blank=True)
    nro_afiliado    = models.CharField('Nº afiliado', max_length=50, blank=True)
    apto_psicofisico     = models.BooleanField('Apto psicofísico', null=True, blank=True)
    fecha_apto           = models.DateField('Fecha del apto', blank=True, null=True)
    observaciones_salud  = models.TextField(
        'Observaciones de salud', blank=True,
        help_text='Alergias, medicación habitual, condiciones relevantes'
    )

    # ── Notas internas ────────────────────────────────────────────
    notas_internas = models.TextField('Notas internas (RRHH)', blank=True)

    # ── Auditoría ─────────────────────────────────────────────────
    fecha_modificacion = models.DateTimeField(auto_now=True)

    objects         = UsuarioManager()
    USERNAME_FIELD  = 'username'
    REQUIRED_FIELDS = ['email']

    class Meta:
        verbose_name        = 'Usuario'
        verbose_name_plural = 'Usuarios'

    def __str__(self):
        return self.username

    def get_full_name(self):
        return f"{self.first_name or ''} {self.last_name or ''}".strip() or self.username

    def get_short_name(self):
        return self.first_name or self.username

    def get_edad(self):
        if not self.fecha_nacimiento:
            return None
        hoy  = timezone.localtime().date()
        edad = hoy.year - self.fecha_nacimiento.year
        if (hoy.month, hoy.day) < (self.fecha_nacimiento.month, self.fecha_nacimiento.day):
            edad -= 1
        return edad

    def get_antiguedad(self):
        """Antigüedad como string legible. Ej: '2 años y 3 meses'."""
        if not self.fecha_ingreso:
            return None
        fin         = self.fecha_egreso or timezone.localtime().date()
        meses_total = (fin.year  - self.fecha_ingreso.year)  * 12 + \
                      (fin.month - self.fecha_ingreso.month)
        años  = meses_total // 12
        meses = meses_total  % 12
        if años > 0 and meses > 0:
            return f"{años} año{'s' if años > 1 else ''} y {meses} mes{'es' if meses > 1 else ''}"
        if años > 0:
            return f"{años} año{'s' if años > 1 else ''}"
        return f"{meses} mes{'es' if meses > 1 else ''}"

    def get_direccion_completa(self):
        partes = [self.calle, self.numero, self.piso_depto,
                  self.barrio, self.localidad, self.provincia]
        return ', '.join(p for p in partes if p)


# ══════════════════════════════════════════════════════════════════
#  RECUPERACIÓN DE CONTRASEÑA — código numérico enviado por mail
# ══════════════════════════════════════════════════════════════════

VIGENCIA_CODIGO_RECUPERACION = 15  # minutos
INTENTOS_MAXIMOS_CODIGO_RECUPERACION = 5


class CodigoRecuperacionPassword(models.Model):
    usuario  = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name='codigos_recuperacion')
    codigo   = models.CharField(max_length=6)
    creado   = models.DateTimeField(auto_now_add=True)
    usado    = models.BooleanField(default=False)
    intentos = models.PositiveSmallIntegerField(default=0)

    class Meta:
        verbose_name        = 'Código de recuperación de contraseña'
        verbose_name_plural = 'Códigos de recuperación de contraseña'
        ordering = ['-creado']

    def __str__(self):
        return f'{self.usuario.username} · {timezone.localtime(self.creado):%d/%m/%Y %H:%M}'

    def expirado(self):
        limite = self.creado + timezone.timedelta(minutes=VIGENCIA_CODIGO_RECUPERACION)
        return timezone.now() > limite

    def vigente(self):
        return not self.usado and not self.expirado() and self.intentos < INTENTOS_MAXIMOS_CODIGO_RECUPERACION


# ══════════════════════════════════════════════════════════════════
#  PERMISO OVERRIDE
# ══════════════════════════════════════════════════════════════════

class UsuarioPermisoOverride(models.Model):
    """
    Override individual por usuario.
    concedido=True  → tiene el permiso aunque el rol no lo tenga.
    concedido=False → NO tiene el permiso aunque el rol sí lo tenga.
    """
    usuario   = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name='overrides')
    permiso   = models.CharField(max_length=50, choices=PERMISOS_CHOICES)
    concedido = models.BooleanField()

    class Meta:
        unique_together = ('usuario', 'permiso')

    def __str__(self):
        estado = 'PERMITE' if self.concedido else 'DENIEGA'
        return f"{self.usuario.username} — {estado} — {self.permiso}"


# ══════════════════════════════════════════════════════════════════
#  ESTUDIOS DEL PERSONAL
# ══════════════════════════════════════════════════════════════════

class UsuarioEstudio(models.Model):

    NIVEL_CHOICES = [
        ('primario',      'Primario'),
        ('secundario',    'Secundario'),
        ('terciario',     'Terciario / Técnico'),
        ('universitario', 'Universitario'),
        ('posgrado',      'Posgrado / Maestría'),
        ('doctorado',     'Doctorado'),
        ('curso',         'Curso / Taller'),
        ('idioma',        'Idioma'),
        ('otro',          'Otro'),
    ]
    ESTADO_CHOICES = [
        ('completo',   'Completo'),
        ('en_curso',   'En curso'),
        ('incompleto', 'Incompleto / Abandonado'),
    ]

    usuario       = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name='estudios')
    nivel         = models.CharField(max_length=20, choices=NIVEL_CHOICES)
    titulo        = models.CharField('Título / Carrera', max_length=200)
    institucion   = models.CharField('Institución', max_length=200, blank=True)
    estado        = models.CharField(max_length=15, choices=ESTADO_CHOICES, default='completo')
    fecha_inicio  = models.DateField(blank=True, null=True)
    fecha_fin     = models.DateField('Fecha de finalización / egreso', blank=True, null=True)
    promedio      = models.DecimalField('Promedio / calificación', max_digits=4, decimal_places=2,
                        blank=True, null=True)
    observaciones = models.TextField(blank=True)

    class Meta:
        ordering        = ['-fecha_fin', '-fecha_inicio']
        verbose_name    = 'Estudio'
        verbose_name_plural = 'Estudios'

    def __str__(self):
        return f"{self.get_nivel_display()} — {self.titulo} ({self.usuario.username})"


# ══════════════════════════════════════════════════════════════════
#  EXPERIENCIA LABORAL PREVIA
# ══════════════════════════════════════════════════════════════════

class UsuarioExperienciaLaboral(models.Model):

    MOTIVO_EGRESO_CHOICES = [
        ('renuncia',      'Renuncia voluntaria'),
        ('despido',       'Despido'),
        ('mutuo_acuerdo', 'Mutuo acuerdo'),
        ('fin_contrato',  'Fin de contrato'),
        ('cierre',        'Cierre de empresa'),
        ('otro',          'Otro'),
    ]

    usuario             = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name='experiencias')
    empresa             = models.CharField('Empresa / Empleador', max_length=200)
    puesto              = models.CharField('Puesto / Cargo', max_length=150)
    area                = models.CharField('Área', max_length=100, blank=True)
    descripcion         = models.TextField('Descripción de tareas', blank=True)
    fecha_inicio        = models.DateField()
    fecha_fin           = models.DateField(blank=True, null=True,
                              help_text='Dejar vacío si es el trabajo actual.')
    trabajo_actual      = models.BooleanField('Es trabajo actual', default=False)
    motivo_egreso       = models.CharField(max_length=20, choices=MOTIVO_EGRESO_CHOICES, blank=True)
    referencia_nombre   = models.CharField('Nombre referencia laboral', max_length=150, blank=True)
    referencia_contacto = models.CharField('Contacto referencia', max_length=150, blank=True,
                              help_text='Teléfono o email del referente')
    observaciones       = models.TextField(blank=True)

    class Meta:
        ordering        = ['-fecha_inicio']
        verbose_name    = 'Experiencia laboral'
        verbose_name_plural = 'Experiencias laborales'

    def __str__(self):
        return f"{self.puesto} en {self.empresa} ({self.usuario.username})"

    def get_duracion(self):
        fin   = self.fecha_fin or timezone.localtime().date()
        meses = (fin.year - self.fecha_inicio.year) * 12 + (fin.month - self.fecha_inicio.month)
        años  = meses // 12
        resto = meses  % 12
        if años > 0 and resto > 0:
            return f"{años}a {resto}m"
        if años > 0:
            return f"{años} año{'s' if años > 1 else ''}"
        return f"{meses} mes{'es' if meses > 1 else ''}"


# ══════════════════════════════════════════════════════════════════
#  CAPACITACIONES INTERNAS / ONBOARDING
# ══════════════════════════════════════════════════════════════════

class UsuarioCapacitacion(models.Model):

    TIPO_CHOICES = [
        ('onboarding', 'Onboarding / Inducción'),
        ('tecnica',    'Capacitación técnica'),
        ('seguridad',  'Seguridad e higiene'),
        ('blandas',    'Habilidades blandas'),
        ('normativa',  'Normativa / Compliance'),
        ('producto',   'Producto / Servicio'),
        ('otro',       'Otro'),
    ]
    RESULTADO_CHOICES = [
        ('aprobado',    'Aprobado'),
        ('desaprobado', 'Desaprobado'),
        ('en_curso',    'En curso'),
        ('pendiente',   'Pendiente'),
        ('no_aplica',   'No aplica'),
    ]
    MODALIDAD_CHOICES = [
        ('presencial',  'Presencial'),
        ('virtual',     'Virtual / Online'),
        ('mixta',       'Mixta'),
        ('autogestivo', 'Autogestivo'),
    ]

    usuario      = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name='capacitaciones')
    nombre       = models.CharField('Nombre de la capacitación', max_length=200)
    tipo         = models.CharField(max_length=20, choices=TIPO_CHOICES, default='tecnica')
    modalidad    = models.CharField(max_length=15, choices=MODALIDAD_CHOICES, blank=True)
    proveedor    = models.CharField('Proveedor / Instructor', max_length=200, blank=True,
                       help_text='Empresa, persona o plataforma que dictó la capacitación')
    fecha_inicio = models.DateField(blank=True, null=True)
    fecha_fin    = models.DateField(blank=True, null=True)
    duracion_hs  = models.DecimalField('Duración (horas)', max_digits=6, decimal_places=1,
                       blank=True, null=True)
    resultado    = models.CharField(max_length=15, choices=RESULTADO_CHOICES, default='pendiente')
    calificacion = models.DecimalField('Calificación obtenida', max_digits=5, decimal_places=2,
                       blank=True, null=True,
                       help_text='Nota o puntaje según escala del proveedor')
    nota_maxima  = models.DecimalField('Nota máxima', max_digits=5, decimal_places=2,
                       blank=True, null=True,
                       help_text='Escala: ej. 10, 100, 5')
    es_obligatoria      = models.BooleanField('Es obligatoria', default=False)
    certificado_emitido = models.BooleanField('Se emitió certificado', default=False)
    vencimiento_cert    = models.DateField('Vencimiento del certificado', blank=True, null=True)
    observaciones       = models.TextField(blank=True)

    class Meta:
        ordering        = ['-fecha_inicio']
        verbose_name    = 'Capacitación'
        verbose_name_plural = 'Capacitaciones'

    def __str__(self):
        return f"{self.nombre} — {self.get_resultado_display()} ({self.usuario.username})"

    def certificado_vigente(self):
        """None = no vence / no aplica. True/False según fecha."""
        if not self.vencimiento_cert:
            return None
        return timezone.localtime().date() <= self.vencimiento_cert


# ══════════════════════════════════════════════════════════════════
#  DOCUMENTOS DEL PERSONAL
# ══════════════════════════════════════════════════════════════════

class UsuarioDocumento(models.Model):

    TIPO_CHOICES = [
        ('dni',           'DNI / Identidad'),
        ('contrato',      'Contrato laboral'),
        ('titulo',        'Título / Certificado de estudios'),
        ('certificado',   'Certificado de capacitación'),
        ('apto_medico',   'Apto médico / psicofísico'),
        ('recibo_sueldo', 'Recibo de sueldo'),
        ('constancia',    'Constancia (AFIP, obra social, etc.)'),
        ('obra_social',   'Documentación obra social'),
        ('otro',          'Otro'),
    ]

    usuario       = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name='documentos')
    tipo          = models.CharField(max_length=20, choices=TIPO_CHOICES, default='otro')
    nombre        = models.CharField('Descripción del archivo', max_length=200)
    archivo       = models.FileField(upload_to=_usuario_doc_path)
    fecha_doc     = models.DateField('Fecha del documento', blank=True, null=True)
    vencimiento   = models.DateField('Fecha de vencimiento', blank=True, null=True)
    observaciones = models.CharField(max_length=300, blank=True)
    subido_el     = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering        = ['-subido_el']
        verbose_name    = 'Documento'
        verbose_name_plural = 'Documentos'

    def __str__(self):
        return f"{self.get_tipo_display()} — {self.nombre} ({self.usuario.username})"

    def vencido(self):
        if not self.vencimiento:
            return False
        return timezone.localtime().date() > self.vencimiento

    def proxima_a_vencer(self, dias=30):
        if not self.vencimiento:
            return False
        from datetime import timedelta
        hoy = timezone.localtime().date()
        return hoy <= self.vencimiento <= hoy + timedelta(days=dias)


# ══════════════════════════════════════════════════════════════════
#  CUENTAS BANCARIAS / BILLETERAS DEL PERSONAL
# ══════════════════════════════════════════════════════════════════

class UsuarioCuentaBancaria(models.Model):
    """
    Permite registrar N cuentas bancarias o billeteras por usuario.
    Reemplaza los campos banco/cbu/alias_cbu del modelo Usuario
    (que se conservan en la BD por compatibilidad pero ya no se usan en la UI).
    """
    TIPO_CHOICES = [
        ('banco',     'Banco'),
        ('billetera', 'Billetera virtual'),
        ('cripto',    'Cripto / Exchange'),
        ('otro',      'Otro'),
    ]

    usuario       = models.ForeignKey(
        Usuario, on_delete=models.CASCADE, related_name='cuentas_bancarias'
    )
    tipo          = models.CharField(max_length=15, choices=TIPO_CHOICES, default='banco')
    nombre        = models.CharField(
        'Banco / Entidad', max_length=150,
        help_text='Ej: Banco Nación, Mercado Pago, Ualá'
    )
    titular       = models.CharField(
        'Titular', max_length=150, blank=True,
        help_text='Solo si difiere del empleado'
    )
    cbu_cvu       = models.CharField('CBU / CVU', max_length=30, blank=True)
    alias         = models.CharField('Alias', max_length=50, blank=True)
    nro_cuenta    = models.CharField('Nº de cuenta', max_length=50, blank=True)
    es_principal  = models.BooleanField(
        'Cuenta principal (cobro de haberes)', default=False
    )
    observaciones = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering            = ['-es_principal', 'nombre']
        verbose_name        = 'Cuenta bancaria'
        verbose_name_plural = 'Cuentas bancarias'

    def __str__(self):
        return f"{self.get_tipo_display()} — {self.nombre} ({self.usuario.username})"


# ══════════════════════════════════════════════════════════════════
#  CLIENTES — modelos auxiliares (van ANTES de Cliente)
# ══════════════════════════════════════════════════════════════════

class GrupoFamiliar(models.Model):
    """
    Agrupa clientes que comparten un mismo terreno, edificio o unidad habitacional.
    Ej: "Familia López — Terreno Av. San Martín 450"
    Dentro del grupo cada cliente tiene su propia unidad (Casa A, Depto 3B, etc.)
    """
    apellido_referencia  = models.CharField(max_length=100,
                               help_text='Apellido o nombre de referencia. Ej: López, Rodríguez')
    direccion_referencia = models.CharField(max_length=300, blank=True,
                               help_text='Dirección del terreno/edificio compartido')
    descripcion          = models.TextField(blank=True)
    fecha_creacion       = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering        = ['apellido_referencia']
        verbose_name    = 'Grupo familiar'
        verbose_name_plural = 'Grupos familiares'

    def __str__(self):
        return f"Familia {self.apellido_referencia}" + (
            f" — {self.direccion_referencia}" if self.direccion_referencia else ''
        )

    def get_nombre_display(self):
        return f"Familia {self.apellido_referencia}"


# ══════════════════════════════════════════════════════════════════
#  CLIENTE — modelo principal
# ══════════════════════════════════════════════════════════════════

class CondicionIVA(models.TextChoices):
    """Condición ante el IVA — la misma lista para Cliente (receptor de
    facturas) y DatosEmpresa (emisor), así facturacion.py puede comparar
    ambas con el mismo vocabulario al decidir Factura A/B/C."""
    RESPONSABLE_INSCRIPTO = 'RI', 'Responsable Inscripto'
    MONOTRIBUTISTA = 'M', 'Monotributista'
    EXENTO = 'E', 'Exento'
    CONSUMIDOR_FINAL = 'CF', 'Consumidor Final'


def _generar_codigo_cliente():
    """
    Genera el próximo código único con formato GK-NNNNNN-XX.
    Números: 000001 → 999999 → reset + avance de letras.
    Letras:  AA → AZ → BA → ... → ZZ.
    Protegido con select_for_update para evitar race conditions.
    """
    ultimo = (
        Cliente.objects
        .select_for_update()
        .exclude(codigo='')
        .order_by('-codigo')
        .values_list('codigo', flat=True)
        .first()
    )

    if not ultimo:
        return 'GK-000001-AA'

    try:
        partes = ultimo.split('-')
        numero = int(partes[1])
        letras = partes[2]
        letra1 = ord(letras[0]) - ord('A')
        letra2 = ord(letras[1]) - ord('A')
    except (IndexError, ValueError):
        return 'GK-000001-AA'

    numero += 1
    if numero > 999999:
        numero  = 0
        letra2 += 1
        if letra2 > 25:
            letra2  = 0
            letra1 += 1
            if letra1 > 25:
                letra1 = 0

    nuevas_letras = chr(ord('A') + letra1) + chr(ord('A') + letra2)
    return f'GK-{numero:06d}-{nuevas_letras}'


class Cliente(models.Model):

    # ── Código único ──────────────────────────────────────────────
    codigo = models.CharField(max_length=15, unique=True, blank=True,
                 help_text='Generado automáticamente. Formato: GK-000000-AA')

    # ── Tipo ──────────────────────────────────────────────────────
    TIPO_CHOICES = [
        ('persona', 'Persona física'),
        ('empresa', 'Empresa / Persona jurídica'),
    ]
    tipo = models.CharField(max_length=10, choices=TIPO_CHOICES, default='persona')

    # ── Estado ────────────────────────────────────────────────────
    ESTADO_CHOICES = [
        ('activo',     'Activo'),
        ('inactivo',   'Inactivo'),
        ('potencial',  'Potencial'),
        ('suspendido', 'Suspendido'),
    ]
    estado = models.CharField(max_length=15, choices=ESTADO_CHOICES, default='activo')

    # ── Scoring y riesgo ──────────────────────────────────────────
    #  Riesgo de PAGO del cliente (¿cumple si le vendo en cuotas / le
    #  acepto un cheque?). 0–1000, arranca en 1000. Lo calcula solo el
    #  motor de core/scoring.py — no se edita a mano salvo por
    #  `scoring_override`. Ver Cliente.recalcular_scoring().
    scoring = models.IntegerField(default=1000,
                  help_text='Riesgo de pago (0–1000). Lo calcula el sistema; 1000 = sin historial / excelente.')
    #  Lo que dio el cálculo automático puro, sin el override manual —
    #  para poder mostrar "ajustado a mano a X, el cálculo daba Y".
    scoring_calculado = models.IntegerField(default=1000)
    scoring_sin_historial = models.BooleanField(default=True,
                                help_text='El cliente nunca compró en cuotas ni pagó con cheque.')
    #  Desglose del cálculo (lista de {concepto, detalle, puntos}) para
    #  la vista "¿por qué tiene este número?".
    scoring_desglose = models.JSONField(null=True, blank=True, default=None)
    scoring_actualizado_el = models.DateTimeField(null=True, blank=True)

    #  Override manual: si está seteado, `scoring` lo refleja y el cálculo
    #  automático queda solo como referencia. Pegajoso hasta que alguien
    #  lo saque ("volver al automático").
    scoring_override = models.IntegerField(null=True, blank=True,
                           help_text='Puntaje fijado a mano. Reemplaza al cálculo automático.')
    scoring_override_motivo = models.CharField(max_length=300, blank=True)
    scoring_override_por = models.ForeignKey(
        Usuario, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='scorings_ajustados',
    )
    scoring_override_el = models.DateTimeField(null=True, blank=True)

    NIVEL_RIESGO_CHOICES = [
        ('bajo',  'Bajo'),
        ('medio', 'Medio'),
        ('alto',  'Alto'),
    ]
    #  Derivado del `scoring` efectivo (ver recalcular_scoring). Se deja
    #  como campo materializado para poder filtrar la lista de clientes
    #  por banda sin recalcular.
    nivel_riesgo = models.CharField(max_length=10, choices=NIVEL_RIESGO_CHOICES,
                       default='bajo', blank=True)

    # ── Identificación — Persona física ───────────────────────────
    nombre           = models.CharField(max_length=150, blank=True)
    apellido         = models.CharField(max_length=150, blank=True)
    dni              = models.CharField('DNI', max_length=20, blank=True)
    cuil             = models.CharField('CUIL', max_length=20, blank=True)
    fecha_nacimiento = models.DateField(blank=True, null=True)
    genero           = models.CharField(max_length=20, blank=True)
    ocupacion        = models.CharField(max_length=100, blank=True)

    # ── Identificación — Empresa ──────────────────────────────────
    razon_social     = models.CharField('Razón social', max_length=200, blank=True)
    nombre_comercial = models.CharField('Nombre comercial', max_length=200, blank=True)
    cuit             = models.CharField('CUIT', max_length=20, blank=True)
    cond_iva         = models.CharField('Condición ante IVA', max_length=2,
                           choices=CondicionIVA.choices, blank=True,
                           help_text='Se usa para decidir si corresponde Factura A, B o C al facturar.')
    rubro            = models.CharField(max_length=100, blank=True)
    sitio_web        = models.URLField(blank=True)
    fecha_fundacion  = models.DateField(blank=True, null=True)

    # ── Contacto digital ──────────────────────────────────────────
    email_principal  = models.EmailField(blank=True)
    email_secundario = models.EmailField(blank=True)
    instagram        = models.CharField(max_length=100, blank=True)
    facebook         = models.CharField(max_length=200, blank=True)
    linkedin         = models.URLField(blank=True)

    CANAL_PREFERIDO_CHOICES = [
        ('whatsapp',   'WhatsApp'),
        ('llamada',    'Llamada telefónica'),
        ('email',      'Email'),
        ('sms',        'SMS'),
        ('presencial', 'Presencial'),
    ]
    canal_preferido = models.CharField(max_length=15, choices=CANAL_PREFERIDO_CHOICES,
                          blank=True, default='whatsapp')

    # ── Dirección ─────────────────────────────────────────────────
    calle         = models.CharField(max_length=200, blank=True)
    numero        = models.CharField(max_length=20, blank=True)
    piso_depto    = models.CharField('Piso / Depto', max_length=50, blank=True)
    barrio        = models.CharField(max_length=100, blank=True)
    localidad     = models.CharField(max_length=100, blank=True)
    partido       = models.CharField('Partido / Municipio', max_length=100, blank=True)
    provincia     = models.CharField(max_length=100, blank=True)
    pais          = models.CharField(max_length=100, blank=True, default='Argentina')
    codigo_postal = models.CharField('Código postal', max_length=20, blank=True)

    # ── Grupo familiar / convivencia ──────────────────────────────
    grupo_familiar = models.ForeignKey(
        GrupoFamiliar, on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='clientes',
        verbose_name='Grupo familiar / Terreno'
    )
    unidad_habitacional = models.CharField(max_length=50, blank=True,
                              help_text='Ej: Casa A, Depto 3B, Lote 2')

    # ── Geolocalización ───────────────────────────────────────────
    latitud  = models.DecimalField(max_digits=10, decimal_places=7, blank=True, null=True)
    longitud = models.DecimalField(max_digits=10, decimal_places=7, blank=True, null=True)
    maps_url = models.URLField('URL de mapa', blank=True)

    # ── Foto de perfil ────────────────────────────────────────────
    foto_perfil = models.ImageField(upload_to='clientes/perfiles/', blank=True, null=True)

    # ── Pagaré en blanco (respaldo legal general del cliente) ──────
    #  Distinto del pagaré puntual de una CuentaPorCobrar concreta (ver
    #  CuentaPorCobrar.numero_pagare/foto_pagare): este cubre el total de
    #  TODAS las cuentas activas del cliente en un momento dado (ej. ya
    #  debía $50, se le vende $30 más, firma un pagaré nuevo por $80 acá).
    #  Uno solo — subir una foto nueva reemplaza la anterior.
    numero_pagare = models.CharField(
        max_length=100, blank=True,
        help_text='N° del pagaré en blanco firmado por el total de sus cuentas, si corresponde.',
    )
    foto_pagare = models.ImageField(
        upload_to='clientes/pagares/', blank=True, null=True,
        help_text='Foto del pagaré en blanco ya firmado, por si se pierde el papel.',
    )

    # ── CRM ───────────────────────────────────────────────────────
    notas            = models.TextField('Notas internas', blank=True)
    como_nos_conocio = models.CharField('¿Cómo nos conoció?', max_length=200, blank=True)
    tags             = models.CharField(max_length=500, blank=True,
                           help_text='Etiquetas separadas por coma. Ej: VIP, moroso, potencial')
    referido_por = models.ForeignKey(
        'self', on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='referidos',
        verbose_name='Referido por'
    )
    fecha_desde_cliente    = models.DateField('Cliente desde', blank=True, null=True)
    fecha_ultimo_contacto  = models.DateField(blank=True, null=True)
    fecha_proximo_contacto = models.DateField(blank=True, null=True)

    # ── Auditoría ─────────────────────────────────────────────────
    creado_por         = models.ForeignKey(
        Usuario, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='clientes_creados'
    )
    fecha_alta         = models.DateTimeField(auto_now_add=True)
    fecha_modificacion = models.DateTimeField(auto_now=True)

    class Meta:
        ordering        = ['apellido', 'nombre', 'razon_social']
        verbose_name    = 'Cliente'
        verbose_name_plural = 'Clientes'

    def __str__(self):
        if self.tipo == 'empresa':
            return self.razon_social or self.nombre_comercial or f'Empresa #{self.pk}'
        return f"{self.nombre} {self.apellido}".strip() or f'Cliente #{self.pk}'

    def get_nombre_display(self):
        if self.tipo == 'empresa':
            return self.nombre_comercial or self.razon_social or str(self)
        return f"{self.nombre} {self.apellido}".strip() or str(self)

    def get_direccion_completa(self):
        partes = [self.calle, self.numero, self.piso_depto,
                  self.barrio, self.localidad, self.provincia]
        return ', '.join(p for p in partes if p)

    def tiene_geolocalizacion(self):
        return self.latitud is not None and self.longitud is not None

    def get_tags_lista(self):
        if not self.tags:
            return []
        return [t.strip() for t in self.tags.split(',') if t.strip()]

    def telefono_titular_movil(self):
        return self.telefonos.filter(tipo='movil', es_titular=True).first()

    def telefono_titular_fijo(self):
        return self.telefonos.filter(tipo='fijo', es_titular=True).first()

    def save(self, *args, **kwargs):
        if not self.codigo:
            with transaction.atomic():
                self.codigo = _generar_codigo_cliente()
        super().save(*args, **kwargs)

    # ── Scoring ──────────────────────────────────────────────────
    @property
    def scoring_efectivo(self):
        """El puntaje que vale: el override si está seteado, si no el
        cálculo automático."""
        return self.scoring_override if self.scoring_override is not None else self.scoring_calculado

    @property
    def scoring_banda(self):
        """'excelente' | 'bueno' | 'regular' | 'riesgo' | 'critico'."""
        from core.scoring import banda_de_score
        return banda_de_score(self.scoring_efectivo)[0]

    @property
    def scoring_banda_label(self):
        from core.scoring import BANDA_LABEL
        return BANDA_LABEL.get(self.scoring_banda, self.scoring_banda)

    @property
    def scoring_sin_datos(self):
        """True si nunca compró a crédito ni usó cheques y nadie ajustó el
        puntaje a mano: su 1000 es el valor de arranque, no un buen pagador
        comprobado. Las pantallas muestran "Sin historial" en vez de
        "1000 · Excelente" (igual que el buscador de Nueva Venta)."""
        return self.scoring_sin_historial and self.scoring_override is None

    @property
    def scoring_alerta(self):
        """Frase corta para avisar en la pantalla de venta cuando el
        cliente está en una banda de cuidado — '' si no hay nada que avisar."""
        if self.scoring_banda in ('excelente', 'bueno'):
            return ''
        for fila in (self.scoring_desglose or []):
            if fila.get('concepto') == 'Cuotas vencidas sin pagar':
                return fila.get('detalle', '')
        if self.scoring_banda == 'critico':
            return 'Historial de incumplimientos de pago.'
        return 'Atrasos recurrentes en los pagos.'

    def recalcular_scoring(self, commit=True):
        """
        Recalcula el scoring automático y lo materializa en los campos
        del cliente. Respeta el override manual: si hay uno, `scoring`
        (el efectivo) queda fijado en él, pero `scoring_calculado` y el
        desglose reflejan igual el cálculo real (para poder mostrar
        "ajustado a mano, el cálculo daba X").

        De paso, si el puntaje EFECTIVO cambió respecto al último punto
        guardado en HistorialScoring, registra uno nuevo — así el gráfico
        de "Historial de scoring" (Estadísticas > Clientes) solo acumula
        puntos donde el número realmente se movió, sin ruido por cada
        recálculo que no cambió nada (la mayoría: cron diario, barrido
        perezoso). Nunca rompe el recálculo si falla (mismo criterio que
        el resto del motor: el scoring es informativo).

        Devuelve el dict de core.scoring.calcular_scoring().
        """
        from core.scoring import calcular_scoring, banda_de_score

        r = calcular_scoring(self)
        self.scoring_calculado      = r['score']
        self.scoring_sin_historial  = r['sin_historial']
        self.scoring_desglose       = r['desglose']
        self.scoring_actualizado_el = timezone.now()

        efectivo = self.scoring_override if self.scoring_override is not None else r['score']
        self.scoring       = efectivo
        self.nivel_riesgo  = banda_de_score(efectivo)[1]

        if commit:
            self.save(update_fields=[
                'scoring', 'scoring_calculado', 'scoring_sin_historial',
                'scoring_desglose', 'scoring_actualizado_el', 'nivel_riesgo',
            ])
            try:
                ultimo = self.historial_scoring.order_by('-fecha').first()
                if ultimo is None or ultimo.score != efectivo:
                    HistorialScoring.objects.update_or_create(
                        cliente=self, fecha=timezone.localtime().date(),
                        defaults={
                            'score': efectivo,
                            'banda': banda_de_score(efectivo)[0],
                            'desglose': r['desglose'],
                            'es_backfill': False,
                        },
                    )
            except Exception:
                import logging
                logging.getLogger(__name__).exception(
                    'No se pudo registrar el historial de scoring del cliente %s', self.pk)
        return r


def recalcular_scoring_cliente(cliente_o_pk):
    """
    Helper para llamar desde los hooks de ventas/caja sin importar el
    modelo Cliente ni preocuparse por errores: el scoring es
    informativo, nunca debe romper una confirmación de venta o de cobro.
    Acepta una instancia de Cliente o un pk (o None → no hace nada).
    """
    if cliente_o_pk is None:
        return
    try:
        cliente = cliente_o_pk if isinstance(cliente_o_pk, Cliente) else Cliente.objects.filter(pk=cliente_o_pk).first()
        if cliente is not None:
            cliente.recalcular_scoring(commit=True)
    except Exception:
        import logging
        logging.getLogger(__name__).exception('No se pudo recalcular el scoring del cliente %s', cliente_o_pk)


_scoring_ultimo_barrido = 0.0
SCORING_BARRIDO_THROTTLE_SEG = 120


def recalcular_scoring_pendientes(limite=25, antiguedad_horas=20):
    """
    Recalcula el scoring de los clientes que quedaron "viejos" (calculado
    hace más de `antiguedad_horas`) o que nunca se calcularon, hasta
    `limite` por llamada.

    Pensado para invocarse "al pasar" desde vistas de alto tráfico (el
    inicio, la lista de clientes) — igual que `descartar_borradores_vencidos`.
    Así la mora, que envejece sola sin que nadie toque la ficha, se
    refleja sin depender de una tarea programada aparte: con el uso
    normal del día el padrón entero se pone al día.

    `limite` acota el costo de cada request; si hay muchos vencidos (p.
    ej. tras varios días sin abrir el sistema) se ponen al día en las
    siguientes cargas de página. `limite=None` → sin tope (lo usa el pase
    diario de notificaciones); `antiguedad_horas=None` → todos.

    Cuando se llama con `limite` (modo perezoso desde las vistas) se
    throttlea a una corrida cada `SCORING_BARRIDO_THROTTLE_SEG` por
    proceso: no tiene sentido rebarrer en cada request. El pase nocturno
    (`limite=None`) nunca se throttlea.

    Nunca propaga excepciones: el scoring es informativo.

    Devuelve cuántos clientes recalculó.
    """
    global _scoring_ultimo_barrido
    if limite is not None:
        import time
        ahora = time.monotonic()
        if ahora - _scoring_ultimo_barrido < SCORING_BARRIDO_THROTTLE_SEG:
            return 0
        _scoring_ultimo_barrido = ahora

    try:
        qs = Cliente.objects.all()
        if antiguedad_horas is not None:
            corte = timezone.now() - timezone.timedelta(hours=antiguedad_horas)
            qs = qs.filter(
                models.Q(scoring_actualizado_el__isnull=True) |
                models.Q(scoring_actualizado_el__lt=corte)
            )
        qs = qs.order_by(models.F('scoring_actualizado_el').asc(nulls_first=True))
        pks = qs.values_list('pk', flat=True)
        pks = list(pks[:limite] if limite else pks)
    except Exception:
        import logging
        logging.getLogger(__name__).exception('No se pudo listar clientes con scoring pendiente')
        return 0

    hechos = 0
    for pk in pks:
        cliente = Cliente.objects.filter(pk=pk).first()
        if cliente is None:
            continue
        try:
            cliente.recalcular_scoring(commit=True)
            hechos += 1
        except Exception:
            import logging
            logging.getLogger(__name__).exception('No se pudo recalcular el scoring del cliente %s', pk)
    return hechos


class HistorialScoring(models.Model):
    """
    Un punto en la línea de tiempo del scoring de un cliente — para el
    gráfico "Historial de scoring" en Estadísticas > Clientes.

    Se crea/actualiza SOLO cuando el puntaje efectivo cambia (ver
    Cliente.recalcular_scoring()): un registro por (cliente, fecha), así
    si el número se mueve dos veces el mismo día el punto de ese día
    queda con el último valor, sin duplicados. `desglose` es una copia
    congelada de core.scoring.calcular_scoring()['desglose'] tal como
    quedó ESE día, para poder explicar cualquier punto del gráfico sin
    tener que recalcular nada.
    """
    cliente = models.ForeignKey(Cliente, on_delete=models.CASCADE, related_name='historial_scoring')
    fecha   = models.DateField()
    score   = models.IntegerField()
    banda   = models.CharField(max_length=20)
    desglose = models.JSONField(default=list)
    es_backfill = models.BooleanField(
        default=False,
        help_text='True si este punto lo generó el comando de reconstrucción '
                   'retroactiva (backfill_historial_scoring) a partir de '
                   'fechas reales del historial, no un recálculo en el momento.',
    )
    creado_el = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = 'Historial de scoring'
        verbose_name_plural = 'Historial de scoring'
        unique_together = [('cliente', 'fecha')]
        ordering = ['fecha']

    def __str__(self):
        return f'{self.cliente} — {self.fecha}: {self.score}'


# ══════════════════════════════════════════════════════════════════
#  TELÉFONOS DEL CLIENTE
# ══════════════════════════════════════════════════════════════════

class ClienteTelefono(models.Model):
    """
    Teléfonos del cliente. Modelo separado para N teléfonos sin límite.
    Regla: solo puede haber UN titular por tipo (móvil/fijo) por cliente.
    """
    TIPO_CHOICES = [
        ('movil', 'Móvil'),
        ('fijo',  'Fijo'),
    ]
    cliente        = models.ForeignKey(Cliente, on_delete=models.CASCADE, related_name='telefonos')
    numero         = models.CharField(max_length=30)
    tipo           = models.CharField(max_length=5, choices=TIPO_CHOICES, default='movil')
    es_titular     = models.BooleanField(default=False,
                         help_text='Número principal de este tipo. Solo uno por tipo por cliente.')
    descripcion    = models.CharField(max_length=100, blank=True,
                         help_text='Ej: trabajo, esposa, emergencia')
    tiene_whatsapp = models.BooleanField(default=False)

    class Meta:
        ordering        = ['-es_titular', 'tipo', 'id']
        verbose_name    = 'Teléfono'
        verbose_name_plural = 'Teléfonos'

    def __str__(self):
        titular = ' (titular)' if self.es_titular else ''
        return f"{self.numero} [{self.get_tipo_display()}]{titular} — {self.cliente}"

    def save(self, *args, **kwargs):
        # Si se marca como titular, desmarcar los otros del mismo tipo
        if self.es_titular:
            ClienteTelefono.objects.filter(
                cliente=self.cliente, tipo=self.tipo, es_titular=True
            ).exclude(pk=self.pk).update(es_titular=False)
        super().save(*args, **kwargs)


# ══════════════════════════════════════════════════════════════════
#  IMÁGENES DEL CLIENTE
# ══════════════════════════════════════════════════════════════════

def _cliente_imagen_path(instance, filename):
    """
    Guarda en media/clientes/<codigo_gk>/filename
    Usa el código GK si está disponible, sino el pk.
    """
    import os
    cliente      = instance.cliente
    carpeta      = cliente.codigo if cliente.codigo else str(cliente.pk)
    nombre_limpio = os.path.basename(filename)
    return f'clientes/{carpeta}/{nombre_limpio}'


class ClienteImagen(models.Model):
    TIPO_CHOICES = [
        ('local',     'Foto del local / oficina'),
        ('fachada',   'Fachada exterior'),
        ('producto',  'Producto o servicio'),
        ('documento', 'Documento'),
        ('equipo',    'Equipo / Instalación'),
        ('otro',      'Otro'),
    ]
    cliente     = models.ForeignKey(Cliente, on_delete=models.CASCADE, related_name='imagenes')
    imagen      = models.ImageField(upload_to=_cliente_imagen_path)
    tipo        = models.CharField(max_length=20, choices=TIPO_CHOICES, default='otro')
    descripcion = models.CharField(max_length=200, blank=True)
    orden       = models.PositiveIntegerField(default=0)
    subida_el   = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['orden', 'subida_el']

    def __str__(self):
        return f"Imagen de {self.cliente} — {self.get_tipo_display()}"


# ══════════════════════════════════════════════════════════════════
#  CONTACTOS ADICIONALES DEL CLIENTE
# ══════════════════════════════════════════════════════════════════

class ClienteContactoAdicional(models.Model):
    ROL_CHOICES = [
        ('administrativo', 'Administrativo'),
        ('tecnico',        'Técnico'),
        ('gerencia',       'Gerencia / Dirección'),
        ('ventas',         'Ventas / Comercial'),
        ('cobranza',       'Cobranza'),
        ('familiar',       'Familiar'),
        ('otro',           'Otro'),
    ]
    cliente  = models.ForeignKey(Cliente, on_delete=models.CASCADE, related_name='contactos_adicionales')
    nombre   = models.CharField(max_length=150)
    apellido = models.CharField(max_length=150, blank=True)
    rol      = models.CharField(max_length=20, choices=ROL_CHOICES, default='otro')
    telefono = models.CharField(max_length=30, blank=True)
    whatsapp = models.CharField(max_length=30, blank=True)
    email    = models.EmailField(blank=True)
    notas    = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ['apellido', 'nombre']

    def __str__(self):
        return f"{self.nombre} {self.apellido} ({self.get_rol_display()}) — {self.cliente}"


# ══════════════════════════════════════════════════════════════════
#  DATOS DE LA EMPRESA
# ══════════════════════════════════════════════════════════════════

def _empresa_logo_path(instance, filename):
    import os
    ext = os.path.splitext(filename)[1].lower()
    return f'empresa/logo{ext}'


class DatosEmpresa(models.Model):
    """
    Modelo singleton para guardar los datos de la empresa.
    Solo debe existir un registro en la base de datos.
    """
    nombre_comercial = models.CharField(max_length=200, default='Mi Empresa')
    eslogan = models.CharField(max_length=200, blank=True)
    razon_social = models.CharField(max_length=200, blank=True)
    cuit = models.CharField(max_length=13, blank=True, help_text='XX-XXXXXXXX-X')
    condicion_iva = models.CharField(max_length=3, choices=CondicionIVA.choices, blank=True)
    domicilio = models.CharField(max_length=300, blank=True)
    # ── Datos fiscales para la factura impresa (exigidos por ARCA en el
    #    modelo visual del comprobante, no se obtienen de ningún lado del
    #    sistema — se cargan una sola vez a mano) ──
    ingresos_brutos = models.CharField(
        'Ingresos Brutos', max_length=20, blank=True,
        help_text='N° de inscripción en Ingresos Brutos (Rentas de tu provincia). '
                   'Si sos Monotributista sin inscripción provincial aparte, se '
                   'suele repetir el mismo CUIT.',
    )
    fecha_inicio_actividades = models.DateField(
        'Fecha de inicio de actividades', null=True, blank=True,
        help_text='La misma que figura en tu Constancia de Inscripción de AFIP/ARCA '
                   '(no la fecha en que empezaste a usar este sistema).',
    )
    telefono = models.CharField(max_length=50, blank=True)
    email = models.EmailField(blank=True)
    logo = models.ImageField(upload_to=_empresa_logo_path, blank=True, null=True)
    actualizado_el = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Datos de la empresa'
        verbose_name_plural = 'Datos de la empresa'

    def __str__(self):
        return self.nombre_comercial

    @classmethod
    def get_solo(cls):
        """
        Devuelve el único registro de DatosEmpresa, creándolo si no existe.
        """
        obj, created = cls.objects.get_or_create(
            pk=1,
            defaults={
                'nombre_comercial': 'Mi Empresa',
            }
        )
        return obj


class AmbienteArca(models.TextChoices):
    TESTING    = 'testing', 'Testing / Homologación'
    PRODUCCION = 'produccion', 'Producción'


class ConfiguracionArca(models.Model):
    """
    Modelo singleton (mismo patrón que DatosEmpresa) con la configuración de
    facturación electrónica ARCA (ex AFIP) de esta instalación: certificado,
    ambiente y punto de venta. Cada cliente de Kairos carga los suyos acá,
    desde Configuración → Facturación Electrónica.
    """
    habilitado = models.BooleanField(
        'Facturación electrónica habilitada', default=False,
        help_text='Si está apagado, las ventas no intentan pedir CAE aunque haya certificado cargado.',
    )
    ambiente = models.CharField(
        max_length=12, choices=AmbienteArca.choices, default=AmbienteArca.TESTING,
    )
    punto_venta = models.PositiveIntegerField(
        'Punto de venta', default=1,
        help_text='Punto de venta habilitado en ARCA como "Web Service / Factura Electrónica".',
    )

    # — Certificado digital —
    # El certificado no es secreto (viaja firmado, es la mitad pública del
    # par). La clave privada sí lo es: se guarda cifrada, nunca en texto
    # plano — ver las propiedades clave_privada / clave_privada más abajo.
    certificado_pem = models.TextField('Certificado (.crt)', blank=True)
    clave_privada_enc = models.TextField('Clave privada (cifrada)', blank=True)

    # — CSR autogenerado (autoservicio, sin terminal) —
    # Se guarda para poder volver a descargarlo más adelante — el mismo
    # CSR sirve tanto para pedir el certificado de testing (WSASS) como
    # el de producción (Administrador de Certificados Digitales), no hay
    # que generar uno para cada ambiente.
    csr_pendiente = models.TextField(blank=True)
    csr_generado_el = models.DateTimeField(null=True, blank=True)

    # — Cache del token WSAA (dura ~12hs, no pedir uno nuevo en cada venta) —
    wsaa_token = models.TextField(blank=True)
    wsaa_sign = models.TextField(blank=True)
    wsaa_expira = models.DateTimeField(null=True, blank=True)

    actualizado_el = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Configuración ARCA'
        verbose_name_plural = 'Configuración ARCA'

    def __str__(self):
        return f'ARCA ({self.get_ambiente_display()})'

    @classmethod
    def get_solo(cls):
        obj, created = cls.objects.get_or_create(pk=1)
        return obj

    @property
    def clave_privada(self):
        """Clave privada descifrada (texto PEM) o '' si no hay ninguna cargada."""
        if not self.clave_privada_enc:
            return ''
        from django.conf import settings
        from cryptography.fernet import Fernet, InvalidToken
        if not settings.ARCA_ENCRYPTION_KEY:
            raise RuntimeError(
                'ARCA_ENCRYPTION_KEY no está configurada — no se puede leer '
                'la clave privada guardada. Revisá el .env del servidor.'
            )
        fernet = Fernet(settings.ARCA_ENCRYPTION_KEY.encode())
        try:
            return fernet.decrypt(self.clave_privada_enc.encode()).decode()
        except InvalidToken:
            raise RuntimeError(
                'No se pudo descifrar la clave privada guardada (¿cambió '
                'ARCA_ENCRYPTION_KEY?). Hay que volver a cargar el certificado.'
            )

    @clave_privada.setter
    def clave_privada(self, valor_pem):
        from django.conf import settings
        from cryptography.fernet import Fernet
        if not valor_pem:
            self.clave_privada_enc = ''
            return
        if not settings.ARCA_ENCRYPTION_KEY:
            raise RuntimeError(
                'ARCA_ENCRYPTION_KEY no está configurada — no se puede guardar '
                'la clave privada de forma segura. Revisá el .env del servidor.'
            )
        fernet = Fernet(settings.ARCA_ENCRYPTION_KEY.encode())
        self.clave_privada_enc = fernet.encrypt(valor_pem.encode()).decode()

    def tiene_certificado(self):
        return bool(self.certificado_pem and self.clave_privada_enc)


class ModoCobranza(models.TextChoices):
    """
    Cómo se le cobra al cliente lo que debe.

    INDIVIDUAL (por defecto): cada venta financiada es su propia deuda
    con su plan de cuotas, su vencimiento y su interés — se cobra deuda
    por deuda. Es el modelo completo, el que necesita, por ejemplo, una
    casa de electrodomésticos (una heladera y un aire son dos créditos
    distintos).

    CUENTA_CORRIENTE: el cliente tiene UN saldo que sube y baja (modelo
    "libreta de almacén" / financiera). Las deudas individuales siguen
    existiendo por debajo (para trazabilidad, ARCA, y para poder volver
    atrás), pero la pantalla muestra un saldo único por cliente y el
    cobro se imputa solo a las deudas más viejas primero (FIFO). NADA
    del modelo de datos cambia al prender esto — ver comentario de
    CuentaPorCobrar y el helper `usa_cuenta_corriente()`.
    """
    INDIVIDUAL       = 'individual',       'Deudas individuales (cuotas por venta)'
    CUENTA_CORRIENTE = 'cuenta_corriente', 'Cuenta corriente (un saldo por cliente)'


class ConfiguracionVentas(models.Model):
    """
    Modelo singleton (mismo patrón que DatosEmpresa / ConfiguracionArca)
    con preferencias operativas de ventas de esta instalación. Se edita
    desde Configuración → Ventas.
    """
    permitir_venta_sin_stock = models.BooleanField(
        'Permitir vender sin stock', default=False,
        help_text=(
            'Si está activo, se puede confirmar una venta aunque no haya '
            'stock suficiente: el stock queda en negativo y el turno de caja '
            'no se puede cerrar hasta cargar la mercadería que falta '
            '(una compra o un ajuste de stock). Si está apagado, el sistema '
            'rechaza cualquier venta o movimiento que deje stock negativo.'
        ),
    )
    modo_cobranza = models.CharField(
        'Modo de cobranza', max_length=20,
        choices=ModoCobranza.choices, default=ModoCobranza.INDIVIDUAL,
        help_text=(
            'Individual (por defecto): cada venta financiada es una deuda '
            'aparte con su plan de cuotas. Cuenta corriente: el cliente '
            'tiene un solo saldo que sube y baja, y el cobro se imputa a '
            'las deudas más viejas primero. No reescribe ninguna venta '
            'existente — solo cambia cómo se ve y se cobra.'
        ),
    )
    vencidos_baja_automatica = models.BooleanField(
        'Dar de baja los lotes vencidos', default=True,
        help_text=(
            'Si está activo, un lote vencido se da de baja solo como pérdida '
            'por vencimiento, pasados los días de tolerancia. Si está '
            'apagado, queda marcado como vencido hasta que se venda o se dé '
            'de baja a mano.'
        ),
    )
    vencidos_dias_tolerancia = models.PositiveSmallIntegerField(
        'Días de tolerancia para vencidos', default=0,
        help_text=(
            'Días después del vencimiento en los que el lote todavía se '
            'puede vender (con aviso en el carrito). 0 = se da de baja al '
            'día siguiente de vencer.'
        ),
    )
    actualizado_el = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Configuración de ventas'
        verbose_name_plural = 'Configuración de ventas'

    def __str__(self):
        return 'Configuración de ventas'

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class ConfiguracionLimiteContable(models.Model):
    """
    Modelo singleton (mismo patrón que ConfiguracionVentas/ConfiguracionArca)
    con el seguimiento del tope de facturación de la categoría de monotributo
    de esta instalación. Se edita desde Configuración → Límite contable — el
    resumen calculado (tabla de meses, %, aviso) NO se muestra ahí, se
    muestra en Estadísticas → Resumen (ver views_estadisticas.resumen),
    gateado por el mismo permiso que edita esta configuración.

    ARCA evalúa la recategorización de monotributo mirando los ingresos
    brutos de una ventana móvil de los últimos 12 meses (no año calendario;
    ver `limite_anual`), contando todos los medios de pago — efectivo
    incluido — y toda venta confirmada, esté o no facturada electrónicamente
    (ver `solo_facturado_arca`). `incluir_efectivo`/`solo_facturado_arca` no
    cambian lo que la ley exige, solo dan vistas adicionales (proxy de lo
    que es más difícil de no declarar / de lo que queda trazado en ARCA).
    Además del tope anual, `limite_mensual` permite llevar un control del
    mes en curso en paralelo — ninguno de los dos es obligatorio, se
    calcula el que tenga un valor cargado (>0).
    """
    activo = models.BooleanField(
        default=False,
        help_text='Si está apagado, no se calcula ni se muestra el resumen de facturación.',
    )
    nombre_categoria = models.CharField(
        max_length=50, blank=True,
        help_text='Categoría de monotributo actual, a modo informativo (ej. "Categoría D").',
    )
    limite_mensual = models.DecimalField(
        max_digits=14, decimal_places=2, default=Decimal('0'),
        help_text='Tope de facturación del mes en curso, opcional (0 = no se controla).',
    )
    limite_anual = models.DecimalField(
        max_digits=14, decimal_places=2, default=Decimal('0'),
        help_text='Tope de ingresos brutos anuales de la categoría según ARCA, opcional (0 = no se controla).',
    )
    incluir_efectivo = models.BooleanField(
        default=True,
        help_text='Prendido (recomendado): cuenta todos los medios de pago, que es lo que '
                   'realmente exige ARCA. Apagado: muestra el acumulado excluyendo efectivo, '
                   'como vista adicional.',
    )
    solo_facturado_arca = models.BooleanField(
        default=False,
        help_text='Apagado (recomendado): cuenta toda venta confirmada, esté o no facturada '
                   'electrónicamente (es ingreso bruto igual). Prendido: cuenta solo lo que '
                   'generó comprobante ARCA (CAE) real, como vista adicional.',
    )
    umbral_alerta_pct = models.PositiveSmallIntegerField(
        default=80,
        help_text='Porcentaje del límite a partir del cual se avisa que se está acercando.',
    )
    actualizado_el = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Configuración de límite contable'
        verbose_name_plural = 'Configuración de límite contable'

    def __str__(self):
        return 'Configuración de límite contable'

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


def config_vencidos():
    """(baja_automatica, dias_tolerancia) — ver ConfiguracionVentas."""
    c = ConfiguracionVentas.get_solo()
    return c.vencidos_baja_automatica, c.vencidos_dias_tolerancia


def permite_venta_sin_stock():
    """
    Atajo global: ¿esta instalación tolera que una venta o un movimiento
    de stock deje el stock en negativo? (ver ConfiguracionVentas).

    Reemplaza al viejo flag por producto `Producto.permite_stock_negativo`
    — se consulta desde ventas, compras y productos. Es una sola fila
    cacheada por la base, barata de consultar.
    """
    return ConfiguracionVentas.get_solo().permitir_venta_sin_stock


def usa_cuenta_corriente():
    """
    Atajo global: ¿esta instalación cobra en modo "cuenta corriente"
    (un saldo por cliente) en vez de deuda por deuda? (ver
    ConfiguracionVentas.modo_cobranza / ModoCobranza).

    Con esto en False (por defecto) el sistema se comporta exactamente
    como siempre: cada venta financiada es su propia CuentaPorCobrar con
    su plan de cuotas. En True, las deudas individuales siguen existiendo
    igual por debajo — solo cambia la presentación (saldo único por
    cliente) y el flujo de cobro (imputación FIFO). Ningún dato se
    reescribe al prender o apagar el flag.
    """
    return ConfiguracionVentas.get_solo().modo_cobranza == ModoCobranza.CUENTA_CORRIENTE


class ContadorBilletes(models.Model):
    """
    Estado compartido del Contador de billetes (la herramienta flotante
    de core/base.html). Una sola fila para toda la instalación —mismo
    patrón singleton que DatosEmpresa / ConfiguracionVentas— así el
    arqueo se ve igual desde cualquier navegador o dispositivo.

    Antes vivía únicamente en el localStorage del navegador: lo que se
    cargaba en una PC no aparecía en otra.

    `denominaciones` es una lista de dicts:
        [{"valor": 1000, "cantidad": 3}, {"valor": 500, "cantidad": 8}]
    ordenada de mayor a menor. La normaliza siempre la vista antes de
    guardar (ver core/views_billetes.py).
    """
    denominaciones = models.JSONField(default=list, blank=True)
    actualizado_el = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Contador de billetes'
        verbose_name_plural = 'Contador de billetes'

    def __str__(self):
        return 'Contador de billetes'

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class Nota(models.Model):
    """
    Anotador global (Herramientas). Pública por defecto — cualquiera con
    "ver_notas" la ve. Si es_privada, solo la ve quien la creó, aunque
    otro usuario tenga permiso para editar/eliminar notas en general.
    """
    titulo = models.CharField(max_length=150)
    contenido = models.TextField()
    es_privada = models.BooleanField(default=False)

    creado_por = models.ForeignKey(
        'Usuario', on_delete=models.SET_NULL,
        null=True, blank=True, related_name='notas_creadas'
    )
    modificado_por = models.ForeignKey(
        'Usuario', on_delete=models.SET_NULL,
        null=True, blank=True, related_name='notas_modificadas'
    )
    fecha_alta         = models.DateTimeField(auto_now_add=True)
    fecha_modificacion = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-fecha_modificacion']

    def __str__(self):
        return self.titulo
