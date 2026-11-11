# Planetary Harmonic Climatology Formulation

## 1. Overview & Motivation

The original IGB Berlin CGI deployment required local access to multi-gigabyte binary meteorology databases (`0511.BIN` through `0612.BIN`). To enable **instant, offline simulations for any coordinates on Earth** directly inside the browser on GitHub Pages without remote databases or multi-gigabyte downloads:

1. The planetary landmass was discretized at $5^\circ \times 5^\circ$ resolution (1,156 land cells).
2. For each cell, 2,920 3-hourly time steps across the full annual cycle were extracted from NOAA GDAS1.
3. Each cell's meteorological variables were decomposed into a 12-parameter Fourier harmonic parameter vector.
4. The entire planetary parameter grid was compressed into an **83.9 KB JSON file** (`climatology_harmonics.json`).

---

## 2. Mathematical Formulation

### 1. Air Temperature Decomposition
The continuous annual temperature oscillation at time $t$ (days) is modeled as:
$$T_{air}(t) = a_0 + a_1 \cos(\omega_1 t) + b_1 \sin(\omega_1 t) + a_2 \cos(\omega_2 t) + b_2 \sin(\omega_2 t) + a_d \cos(\omega_d t) + b_d \sin(\omega_d t) + \xi_{syn}(t)$$

Where:
- $\omega_1 = \frac{2\pi}{365.0}$ (annual fundamental frequency).
- $\omega_2 = \frac{4\pi}{365.0}$ (semi-annual harmonic for asymmetric seasonal heating/cooling).
- $\omega_d = \frac{2\pi}{1.0}$ (diurnal cycle).
- $\xi_{syn}(t)$ is an autoregressive $\text{AR}(1)$ synoptic storm perturbation.

### 2. Synoptic Stochastic Weather Fronts ($\text{AR}(1)$)
Residual weather perturbations exhibit significant lag-1 autocorrelation ($\rho \approx 0.95$):
$$\xi_{syn}(t) = \rho \, \xi_{syn}(t - \Delta t) + \sigma_{noise} \, Z(t), \quad Z(t) \sim \mathcal{N}(0, 1)$$
$$\sigma_{noise} = \sigma_{syn} \sqrt{1 - \rho^2}$$

### 3. Solar Radiation Geometry & Scaling
Solar elevation $\sin\alpha$ is computed as a function of latitude $\phi$, declination $\delta$, and local solar hour angle $h_{solar}$:
$$\sin\alpha = \sin\phi \sin\delta + \cos\phi \cos\delta \cos h_{solar}$$
$$h_{solar} = 15^\circ \times \left( \text{UTC Hour} + \frac{\text{Longitude}}{15} - 12 \right)$$

To ensure exact physical consistency with global energy balance, the diurnal-seasonal envelope is scaled such that its annual mean matches the GDAS1 empirical mean:
$$I_{solar}(t) = \max(0, \sin\alpha(t)) \times \frac{\bar{I}_{GDAS1}}{\frac{1}{N}\sum \max(0, \sin\alpha(t_i))}$$

### 4. Vapor Pressure & Cloud Cover
- Saturated vapor pressure $e_{sat}(T)$ is computed via the Magnus-Tetens formula:
  $$e_{sat}(T) = 6.112 \exp\left(\frac{17.67 T}{T + 243.5}\right) \quad (\text{hPa})$$
- Actual vapor pressure $e_a(t)$ scales with atmospheric temperature swings while respecting the empirical annual mean $e_{a,mean}$.

---

## 3. Spatial Interpolation

For an arbitrary user-specified coordinate $(\phi, \lambda)$:
1. Find the 4 nearest terrestrial grid cells in $(\phi_i, \lambda_i)$ accounting for longitude wrap-around at $\pm 180^\circ$.
2. Compute inverse-distance squared weights:
   $$d_i = \sqrt{(\phi - \phi_i)^2 + (\Delta\lambda_i)^2}$$
   $$w_i = \frac{1}{\max(0.1, d_i)^2}, \quad W = \sum_{i=1}^4 w_i$$
3. Compute the interpolated 12-parameter vector:
   $$P(\phi, \lambda) = \sum_{i=1}^4 \frac{w_i}{W} P_i$$
