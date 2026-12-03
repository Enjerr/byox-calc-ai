# CalcAI Studio (`byox-calc-ai`)

Calculadora científica simbólica (CAS), graficadora 2D/3D/compleja y asistente IA neuro-simbólico diseñada para superar los puntos débiles habituales de CalcMe: tolerancia sintáctica al escribir fórmulas, diagnóstico automático de por qué no aparece una gráfica (con corrección en 1 clic) y verificación paso a paso (*"¿Qué hice mal?"*).

- **Demo web online (GitHub Pages):** https://enjerr.github.io/byox-calc-ai/
- **Repositorio GitHub:** https://github.com/Enjerr/byox-calc-ai

---

## Características principales

- **Entrada tolerante (`src/core/sanitizer.ts`)**: acepta alias en español (`sen`, `tg`, `ctg`, `arcsen`), coma decimal (`2,5`), superíndices Unicode (`x²`, `x³`), barras de valor absoluto (`|x - 2|`), multiplicación implícita (`2sen x`, `2(x+1)`, `3pi`), y prefijos como `y = ...` o `f(x) = ...`.
- **Motor CAS y Álgebra Lineal (`src/core/cas.ts`, `src/core/linalg.ts`)**: derivación simbólica con pasos, integración simbólica + numérica, resolución de ecuaciones, límites, series de Taylor, Gauss-Jordan (RREF), determinante, matriz inversa, transpuesta y regresión lineal.
- **Graficadora multiparadigma (`src/ui/plotter.js`)**:
  - **2D explícito**, **ecuaciones implícitas**, **coordenadas polares** (`r = 4*sin(2*theta)`), **curvas paramétricas** (`param(x(t), y(t))`), raíces/extremos y recta tangente interactiva.
  - **Superficies 3D** interactivas (`z = ...`, rotación con arrastre).
  - **Dominio complejo $\mathbb{C}$** por color de fase/módulo.
- **Diagnóstico IA de gráficas (`src/ai/graphDiagnostics.ts`)**: detecta errores de sintaxis, parámetros libres (crea sliders automáticos), dominios complejos sin parte real, asíntotas y curvas fuera de la vista actual, ofreciendo un botón de solución en 1 clic.
- **Verificador paso a paso `"¿Qué hice mal?"` (`src/ai/stepChecker.ts`)**: detecta errores clásicos en álgebra (p. ej. `(x + 3)^2 -> x^2 + 9`, pérdida de raíz negativa en `x^2 = 9 -> x = 3`, error de signo al despejar), derivadas (regla de la cadena olvidada) e integrales (factor multiplicativo faltante). Funciona **100 % en local sin necesidad de API Key** (opcionalmente admite Gemini u OpenAI BYOK desde **IA API (Opc.)**).

---

## Guía paso a paso para probarlo de forma fácil

### Opción 1: Directamente en el navegador (sin instalar nada)

1. Abre **https://enjerr.github.io/byox-calc-ai/** (o abre el artefacto/build local `docs/index.html` mediante un servidor estático local).
2. **Prueba la entrada tolerante (sin errores tontos de sintaxis)**:
   - En el desplegable superior verás **Clásica: Cúbica + 2sen x**. Fíjate en que la segunda curva está escrita literalmente como `2sen x` (español y sin `*`) y se grafica directamente junto con sus raíces y extremos.
   - Pulsa **+ Expresión** y prueba a escribir `|x| + x² - 1,5` o usa el botón **⌨ Teclado**.
3. **Prueba el Diagnóstico IA cuando una gráfica "no sale"**:
   - En el desplegable superior selecciona **⚠️ Fallo gráfica: sqrt(x - 50)** -> El panel **DIAGNÓSTICO IA DE LA GRÁFICA** detectará que el dominio empieza en $x \ge 50$ (fuera del rango $[-10, 10]$) y te dará un botón para **centrar automáticamente la vista en la curva**.
   - Selecciona **⚠️ Fallo gráfica: sqrt(-x^2 - 1)** -> La IA explicará que en $\mathbb{R}$ el radicando siempre es negativo y te ofrecerá cambiar en 1 clic a la vista **ℂ Complejo**.
   - Selecciona **⚠️ Fallo gráfica: a*x^2 + b*x + c** -> Generará sliders interactivos para `a`, `b` y `c` al instante.
   - Selecciona **⚠️ Fallo gráfica: x^2 + y^2 = -4** y **⚠️ Asíntota: 1/(x - 2)** para ver cómo explica conjuntos solución vacíos y discontinuidades asintóticas.
4. **Prueba otros modos gráficos**:
   - Elige **Implícita: Lemniscata**, **Polar: Rosa 4 pétalos**, **Paramétrica: Lissajous** o **Superficie 3D: z = sin(r)/r** (arrastra sobre el lienzo en 3D para rotar la superficie).
   - Activa **Tangente** en la barra superior del lienzo y mueve el ratón sobre una curva 2D para ver pendiente y recta tangente en tiempo real.
5. **Prueba "¿Qué hice mal?" (revisión paso a paso)**:
   - Ve a la pestaña **¿Qué hice mal?**.
   - Haz clic en cualquiera de los 5 botones rápidos:
     - `(x+3)² → x²+9` (detecta el término cruzado `6*x` omitido)
     - `x²=9 → x=3` (avisa de la raíz `-3` perdida)
     - `2x+4=10 → 2x=14` (marca el error de signo al pasar `+4`)
     - `d/dx sin(2x)` (avisa de la regla de la cadena `·2` faltante en `cos(2x)`)
     - `∫ cos(3x)dx` (avisa del factor `1/3` faltante en `sin(3x) + C`)
   - También puedes escribir tus propios pasos línea a línea y pulsar **Analizar pasos con IA**.
6. **Prueba CAS, Matrices y Tutor IA**:
   - En **CAS & Matrices**, prueba **Derivar d/dx**, **Integrar ∫**, **Resolver = 0**, **Límite**, **Taylor**, o las operaciones matriciales **Gauss-Jordan RREF**, **Det**, **Inversa**, **Transpuesta** y **Regresión Lineal**.
   - En **Tutor IA**, pregunta cosas como `¿Por qué no se ve la gráfica?`, `deriva sin(2x)` o `x^2 - 5x + 6 = 0`.

---

### Opción 2: Ejecutar tests y recompilar en local (Node.js)

Requisitos: **Node.js 22+** (usa `node --test` y `stripTypeScriptTypes` nativos, sin dependencias externas).

```bash
git clone https://github.com/Enjerr/byox-calc-ai.git
cd byox-calc-ai

# 1. Ejecutar los 5 suites de pruebas unitarias e integración
node --test tests/calc.test.ts

# 2. Recompilar el bundle web modular en docs/ y pasar smoke tests VM
node scripts/build-web.ts
```

Para abrirlo localmente en servidor web estático (evita restricciones de `file://` en algunos navegadores):

```bash
npx --yes serve docs
```

---

## Estructura del proyecto

```text
byox-calc-ai/
├── src/
│   ├── core/          # types, sanitizer, parser, evaluator, cas, linalg
│   ├── ai/            # graphDiagnostics, stepChecker
│   └── ui/            # template.html, plotter.js, ui-render.js, ui-events.js
├── scripts/
│   └── build-web.ts   # Empaquetador sin dependencias externas + verificación VM
├── tests/
│   └── calc.test.ts   # Pruebas del sanitizador, parser, CAS, diagnóstico y pasos
└── docs/              # Sitio estático listo para GitHub Pages
```
