/* Plantilla Vidriera: la persiana de chapa, en WebGL y sin librerías.
   Un solo rectángulo: para cada punto se calcula qué parte de la cortina le toca
   (arriba se enrolla en el tambor), la curva de la tablilla y cómo le pega la luz.
   Si el equipo no puede, queda la versión de CSS (ver .vd-hoja en lumina.css). */
(function () {
    'use strict';

    var VERTICE = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
    var PUNTO = [
        '#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
        'uniform vec2 R;uniform float borde,paso,radio,dpr,altoTex,luz,barra;uniform vec3 chapa,letra,relieve;uniform sampler2D tex;',
        'float azar(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13);}',
        'float ruido(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(azar(i),azar(i+vec2(1,0)),f.x),mix(azar(i+vec2(0,1)),azar(i+vec2(1,1)),f.x),f.y);}',
        // Largo de cortina entre el techo y la altura y: recto abajo, enrollado en el tambor arriba.
        'float arco(float y){return y<radio?radio*(1.-asin(clamp((radio-y)/radio,0.,1.))):y;}',
        'float caja(vec2 p,vec2 m,float r){vec2 q=abs(p)-m+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}',
        'void main(){',
        ' vec2 p=vec2(gl_FragCoord.x,R.y*dpr-gl_FragCoord.y)/dpr;',
        ' float hay=smoothstep(borde+.6,borde-.6,p.y);if(hay<=0.){gl_FragColor=vec4(0.);return;}',
        ' float d=arco(borde)-arco(p.y),giro=p.y<radio?asin(clamp((radio-p.y)/radio,0.,1.)):0.;',
        ' float s=d-barra,f=fract(s/paso);vec3 color=chapa;vec3 n=vec3(0.,0.,1.);float surco=1.,brillo=.5;',
        ' if(s>0.){',
        '  float lejos=min(f,1.-f);',
        '  n=vec3((ruido(vec2(p.x*.011,s*.016))-.5)*.42,-cos(3.1416*f)*.95+(ruido(vec2(p.x*.02,floor(s/paso)*3.7))-.5)*.14,1.);',
        '  surco=mix(.34,1.,smoothstep(0.,.13,f))*mix(.72,1.,smoothstep(1.,.93,f));',
        '  if(s<altoTex){',
        '   vec4 t=texture2D(tex,vec2(p.x/R.x,s/altoTex));',
        // La pintura se gasta donde las tablillas rozan entre sí.
        '   float gasto=smoothstep(.58,.8,ruido(vec2(p.x*.3,s*.5))*.55+ruido(vec2(p.x*.045,s*.08))*.45)*smoothstep(.2,.02,lejos)*.75;',
        '   color=mix(color,relieve,t.g*(1.-gasto));color=mix(color,letra,t.r*(1.-gasto));',
        '  }',
        ' }else{',
        // El zócalo de la cortina: caño, goma y las dos manijas.
        '  float k=d/barra;color=mix(chapa,vec3(.5),.22)*.8;n=vec3(0.,(k-.45)*1.7,1.);surco=k<.16?.25:1.;brillo=.9;',
        '  vec2 c=vec2(abs(p.x-R.x*.5)-min(R.x*.2,190.),d-barra*.58);float m=caja(c,vec2(34.,barra*.17),3.);',
        '  surco*=mix(.3,1.,smoothstep(-1.,1.,m));',
        '  float cerradura=length(vec2(p.x-R.x*.5,d-barra*.58))-barra*.2;color=mix(letra*.8,color,smoothstep(-.7,.7,cerradura));surco*=mix(.4,1.,smoothstep(-.7,.7,abs(cerradura+barra*.1)-.6));',
        ' }',
        ' n=normalize(vec3(n.x,n.y*cos(giro)+n.z*sin(giro),n.z*cos(giro)-n.y*sin(giro)));',
        ' vec3 L=normalize(vec3((luz-p.x/R.x)*1.3,.85,.9));',
        ' float difusa=max(dot(n,L),0.),alto=pow(max(dot(n,normalize(L+vec3(0.,0.,1.))),0.),26.);',
        ' float alero=mix(.42,1.,smoothstep(0.,radio*1.5,p.y));',
        ' vec3 sale=color*(.32+.94*difusa);sale/=max(1.,max(sale.r,max(sale.g,sale.b)));',
        ' sale=(sale+alto*.2*brillo)*surco*alero;',
        ' gl_FragColor=vec4(sale*hay,hay);}'
    ].join('\n');

    function rgb(texto) {   // "#RRGGBB" → 0..1
        var n = parseInt(texto.trim().slice(1), 16);
        return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }

    // Devuelve null si no se puede: quien llama deja la persiana de CSS.
    window.VidrieraPersiana = function (lienzo) {
        var gl = lienzo.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' });
        if (!gl) return null;
        function parte(tipo, fuente) {
            var s = gl.createShader(tipo);
            gl.shaderSource(s, fuente);
            gl.compileShader(s);
            return s;
        }
        var pr = gl.createProgram();
        gl.attachShader(pr, parte(gl.VERTEX_SHADER, VERTICE));
        gl.attachShader(pr, parte(gl.FRAGMENT_SHADER, PUNTO));
        gl.linkProgram(pr);
        if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
        gl.useProgram(pr);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.bindAttribLocation(pr, 0, 'a');
        gl.vertexAttribPointer(gl.getAttribLocation(pr, 'a'), 2, gl.FLOAT, false, 0, 0);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);   // el renglón de abajo del dibujo es el borde de abajo de la cortina
        var u = {};
        ['R', 'borde', 'paso', 'radio', 'dpr', 'altoTex', 'luz', 'barra', 'chapa', 'letra', 'relieve'].forEach(function (n) { u[n] = gl.getUniformLocation(pr, n); });

        return {
            // `pintura`: lienzo 2D con las letras en el canal rojo y su filete en el verde.
            preparar: function (ancho, alto, dpr, m, pintura, colores) {
                lienzo.width = Math.round(ancho * dpr);
                lienzo.height = Math.round(alto * dpr);
                gl.viewport(0, 0, lienzo.width, lienzo.height);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, pintura);
                gl.uniform2f(u.R, ancho, alto);
                gl.uniform1f(u.dpr, dpr);
                gl.uniform1f(u.paso, m.paso);
                gl.uniform1f(u.radio, m.radio);
                gl.uniform1f(u.barra, m.barra);
                gl.uniform1f(u.altoTex, m.altoPintura);
                this.colores(colores);
            },
            colores: function (c) {
                gl.uniform3fv(u.chapa, rgb(c.chapa));
                gl.uniform3fv(u.letra, rgb(c.letra));
                gl.uniform3fv(u.relieve, rgb(c.relieve));
            },
            dibujar: function (borde, luz) {
                gl.uniform1f(u.borde, borde);
                gl.uniform1f(u.luz, luz);
                gl.drawArrays(gl.TRIANGLES, 0, 3);
            },
            perdida: function () { return gl.isContextLost(); }
        };
    };
})();
