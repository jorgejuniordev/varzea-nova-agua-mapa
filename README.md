# Poços de Várzea Nova

Mapa de campo para achar poços cadastrados, pegar a coordenada exata e marcar no local se ainda dá água.

## Uso

```bash
npm install
npm run dev
```

O servidor sobe em HTTPS. No celular, na mesma rede, abra o endereço `https://…:5180` e aceite o certificado local. Sem HTTPS o navegador bloqueia o GPS.

1. Toque em **GPS**.
2. Filtro **Bombeando** lista os poços que o SIAGAS marcou como em operação.
3. Toque no poço e use **Ir no Google Maps**.
4. No local, **Marcar poço aqui**. As marcas ficam no aparelho.
5. Em **Lista**, exporte as marcas.

## Dados

- Poços: SIAGAS / Serviço Geológico do Brasil, município IBGE 2933158.
- Limite: IBGE.
- Geologia de fundo: SGB, escala 1:1.000.000. Serve de contexto, não de garantia de água.
- Satélite: Esri. A visão de rua e a navegação abrem no Google Maps.

Atualizar o cadastro:

```bash
npm run dados
```

A situação “Bombeando” é do cadastro, não uma visita de hoje. Confirme no poço.
