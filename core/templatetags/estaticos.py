"""
{% estatico 'ruta' %}: igual que {% static %}, con la versión del archivo al
final (…/kinetic.css?v=3fa9c1d2).

El navegador guarda los estáticos por su dirección. Si el archivo cambia y la
dirección no, después de actualizar el sistema puede mezclar la página nueva
con un CSS o un JS viejos, y se ve rota hasta que esa copia vence. La versión
sale del contenido: cambia sola y solo cuando cambia el archivo.
"""
import hashlib
from functools import lru_cache
from pathlib import Path

from django import template
from django.conf import settings
from django.contrib.staticfiles import finders
from django.templatetags.static import static

register = template.Library()


@lru_cache(maxsize=512)
def _huella(ruta, modificado, tamano):
    return hashlib.md5(Path(ruta).read_bytes(), usedforsecurity=False).hexdigest()[:8]


def _archivo(nombre):
    """El archivo que de verdad recibe el visitante: en producción, el que dejó collectstatic."""
    if not settings.DEBUG and settings.STATIC_ROOT:
        publicado = Path(settings.STATIC_ROOT) / nombre
        if publicado.is_file():
            return publicado
    return finders.find(nombre)


def version(nombre):
    ruta = _archivo(nombre)
    if not ruta:
        return ''
    datos = Path(ruta).stat()
    return _huella(str(ruta), datos.st_mtime_ns, datos.st_size)


@register.simple_tag
def estatico(nombre):
    direccion, v = static(nombre), version(nombre)
    return f'{direccion}?v={v}' if v else direccion
