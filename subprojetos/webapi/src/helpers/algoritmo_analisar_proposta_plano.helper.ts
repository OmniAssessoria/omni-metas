import { PLANOS_DISPONIVEIS } from "../configs/planos_proposta.config";

export interface LinhaRequisitoAnalise {
  numero_linha: string;
  plano_atual: string;
  gb_atual: number;
  valor_atual: number;
  valor_minimo_permitido: number;
}

interface PlanoCatalogoIndexado {
  originalIndex: number;
  gb: number;
  bonus: number;
  valor: number;
  valorCentavos: number;
}

interface EstadoDP {
  gbBase: number;
  bonus: number;
  totalGbComBonus: number;
  indicesPlanos: number[];
}

export class AnalisadorPlanosHelper {
  private readonly PERCENTUAL_MANUTENCAO_MINIMA = 95; // Redução máxima de 5% por linha (mantém >= 95%)
  private readonly MARGEM_AUMENTO_INICIAL = 1.06;     // +6% inicial na oferta Mais GB
  private readonly MARGEM_AUMENTO_MAXIMA = 1.40;      // +40% teto máximo na oferta Mais GB
  private readonly PASSO_MARGEM_AUMENTO = 0.02;       // Incremento de 2% por tentativa

  private arredondarCentavos(valor: number): number {
    return Math.round(valor * 100) / 100;
  }

  private paraCentavos(valor: number): number {
    return Math.round(valor * 100);
  }

  /**
   * Calcula o valor mínimo exato (teto de 5% de redução) em reais para exibição/auditoria.
   * Ex.: R$ 52,63 -> R$ 50,00 (pois R$ 49,99 representaria 5,016% de redução).
   */
  private calcularValorMinimoLinha(valorAtualLinha: number): number {
    const linhaCentavos = this.paraCentavos(valorAtualLinha);
    const minimoCentavos = Math.ceil(
      (linhaCentavos * this.PERCENTUAL_MANUTENCAO_MINIMA) / 100,
    );
    return minimoCentavos / 100;
  }

  /**
   * Valida a parede de valor por linha sem erro de ponto flutuante.
   * Retorna true somente se a redução for de no máximo 5,00%.
   */
  private atendeParedeDeValor(
    valorPlano: number,
    valorAtualLinha: number,
  ): boolean {
    const planoCentavos = this.paraCentavos(valorPlano);
    const linhaCentavos = this.paraCentavos(valorAtualLinha);
    return planoCentavos * 100 >= linhaCentavos * this.PERCENTUAL_MANUTENCAO_MINIMA;
  }

  public extrairGb(texto: any): number {
    if (!texto) return 0;
    if (typeof texto === "number") return texto;

    const textoStr = String(texto);

    if (/MB/i.test(textoStr)) {
      const match = textoStr.match(/(\d+)\s*MB/i);
      if (match) {
        const mb = parseInt(match[1], 10);
        return mb / 1000;
      }
    }

    const match = textoStr.match(/(\d+)/);
    return match ? parseInt(match[1], 10) : 0;
  }

  public analisarPlanosCliente(servicos: any[]) {
    const planos_agrupados: Record<string, any> = {};
    let total_valor = 0;
    let total_gb = 0;
    let total_linhas = 0;
    const linhas_requisitos: number[] = [];
    const linhas_detalhes: LinhaRequisitoAnalise[] = [];

    for (const servico of servicos) {
      if (servico.linha_ativa === false) continue;

      const plano = servico.plano || "";
      const valor = this.arredondarCentavos(Number(servico.valor) || 0);
      const gbBase = this.extrairGb(plano);
      const valorMinimoPermitido = this.calcularValorMinimoLinha(valor);

      linhas_requisitos.push(gbBase);
      linhas_detalhes.push({
        numero_linha: servico.numero_linha ? String(servico.numero_linha) : "",
        plano_atual: plano,
        gb_atual: gbBase,
        valor_atual: valor,
        valor_minimo_permitido: valorMinimoPermitido,
      });

      if (!planos_agrupados[plano]) {
        planos_agrupados[plano] = {
          quantidade: 0,
          gb_unitario: gbBase,
          valor_unitario: valor,
          total_valor: 0,
          total_gb: 0,
        };
      }

      planos_agrupados[plano].quantidade += 1;

      planos_agrupados[plano].total_valor = this.arredondarCentavos(
        planos_agrupados[plano].total_valor + valor,
      );
      total_valor = this.arredondarCentavos(total_valor + valor);

      planos_agrupados[plano].total_gb += gbBase;
      total_gb += gbBase;
      total_linhas += 1;
    }

    return {
      planos_agrupados,
      total_valor,
      total_gb,
      total_linhas,
      linhas_requisitos,
      linhas_detalhes,
      servicos,
    };
  }

  /**
   * Oferta Econômica:
   * - Aplica parede de valor por linha (redução máxima de 5% no valor da linha).
   * - Não aplica parede de GB (permite reduzir franquia individual e total).
   * - Em empate de menor valor, escolhe o plano com mais GB total (base + bônus).
   */
  public encontrarMelhorOfertaEconomica(analiseAtual: any) {
    const planos = PLANOS_DISPONIVEIS;
    const linhasDetalhes = (analiseAtual.linhas_detalhes ||
      []) as LinhaRequisitoAnalise[];

    if (linhasDetalhes.length === 0) return null;

    let totalValorOferta = 0;
    let totalGbOferta = 0;
    let totalGbComBonusOferta = 0;
    const contagemPlanos: Record<number, any> = {};
    const planosEscolhidosPorLinha: any[] = [];

    for (const linha of linhasDetalhes) {
      const planosValidos = planos
        .map((p, idx) => ({ ...p, originalIndex: idx }))
        .filter((p) => this.atendeParedeDeValor(p.valor, linha.valor_atual));

      if (planosValidos.length === 0) {
        return null;
      }
      planosValidos.sort((a, b) => {
        if (a.valor !== b.valor) return a.valor - b.valor;
        const gbTotalDiff = b.gb + b.bonus - (a.gb + a.bonus);
        if (gbTotalDiff !== 0) return gbTotalDiff;
        return b.gb - a.gb;
      });

      const melhorPlano = planosValidos[0];

      planosEscolhidosPorLinha.push({
        gb: melhorPlano.gb,
        valor: melhorPlano.valor,
        bonus: melhorPlano.bonus,
      });

      totalValorOferta = this.arredondarCentavos(
        totalValorOferta + melhorPlano.valor,
      );
      totalGbOferta += melhorPlano.gb;
      totalGbComBonusOferta += melhorPlano.gb + melhorPlano.bonus;

      if (!contagemPlanos[melhorPlano.originalIndex]) {
        contagemPlanos[melhorPlano.originalIndex] = {
          gb: melhorPlano.gb,
          valor: melhorPlano.valor,
          bonus: melhorPlano.bonus,
          qtd: 0,
        };
      }
      contagemPlanos[melhorPlano.originalIndex].qtd += 1;
    }

    return {
      combo: Object.values(contagemPlanos),
      planos_por_linha: planosEscolhidosPorLinha,
      total_gb: totalGbOferta,
      total_gb_com_bonus: totalGbComBonusOferta,
      total_valor: totalValorOferta,
    };
  }

  public encontrarMelhorOfertaMaisGb(analiseAtual: any, ofertaEconomica?: any) {
    const planos = PLANOS_DISPONIVEIS;
    const linhasDetalhes = (analiseAtual.linhas_detalhes ||
      []) as LinhaRequisitoAnalise[];

    if (linhasDetalhes.length === 0) return null;

    const valorEco = ofertaEconomica ? ofertaEconomica.total_valor : -1;
    const valorEcoCentavos =
      ofertaEconomica ? this.paraCentavos(ofertaEconomica.total_valor) : -1;
    const gbTotalEco = ofertaEconomica
      ? ofertaEconomica.total_gb_com_bonus
      : -1;

    const valorBaseParaMargem = Math.max(analiseAtual.total_valor, valorEco);
    const valorBaseCentavos = this.paraCentavos(valorBaseParaMargem);

    const catalogoIndexado: PlanoCatalogoIndexado[] = planos.map((p, idx) => ({
      originalIndex: idx,
      gb: p.gb,
      bonus: p.bonus,
      valor: p.valor,
      valorCentavos: this.paraCentavos(p.valor),
    }));

    const planosValidosPorLinha: PlanoCatalogoIndexado[][] = linhasDetalhes.map(
      (linha) =>
        catalogoIndexado.filter((p) =>
          this.atendeParedeDeValor(p.valor, linha.valor_atual),
        ),
    );

    if (planosValidosPorLinha.some((lista) => lista.length === 0)) {
      return null;
    }

    const qtdLinhas = linhasDetalhes.length;
    const custoMinimoPorLinha = planosValidosPorLinha.map((lista) =>
      Math.min(...lista.map((p) => p.valorCentavos)),
    );

    const sufixoCustoMinimoCentavos = new Array<number>(qtdLinhas + 1).fill(0);
    for (let i = qtdLinhas - 1; i >= 0; i--) {
      sufixoCustoMinimoCentavos[i] =
        sufixoCustoMinimoCentavos[i + 1] + custoMinimoPorLinha[i];
    }

    const construirCombo = (indicesPlanos: number[]) => {
      const contagem: Record<number, number> = {};
      for (const idx of indicesPlanos) {
        contagem[idx] = (contagem[idx] || 0) + 1;
      }

      return Object.entries(contagem).map(([idxStr, qtd]) => {
        const plano = planos[Number(idxStr)];
        return {
          qtd,
          gb: plano.gb,
          valor: plano.valor,
          bonus: plano.bonus,
        };
      });
    };

    const buscarComLimite = (multiplicadorLimite: number) => {
      const limiteValorCentavos = this.paraCentavos(
        this.arredondarCentavos(valorBaseParaMargem * multiplicadorLimite),
      );

      if (sufixoCustoMinimoCentavos[0] > limiteValorCentavos) {
        return null;
      }

      let estadosAtuais = new Map<number, EstadoDP>();
      estadosAtuais.set(0, {
        gbBase: 0,
        bonus: 0,
        totalGbComBonus: 0,
        indicesPlanos: [],
      });

      for (let i = 0; i < qtdLinhas; i++) {
        const proximosEstados = new Map<number, EstadoDP>();
        const custoMinimoRestante = sufixoCustoMinimoCentavos[i + 1];
        const planosDaLinha = planosValidosPorLinha[i];

        for (const [valorAtualCentavos, estado] of estadosAtuais.entries()) {
          for (const plano of planosDaLinha) {
            const novoValorCentavos = valorAtualCentavos + plano.valorCentavos;
            if (novoValorCentavos + custoMinimoRestante > limiteValorCentavos) {
              continue;
            }

            const novoGbBase = estado.gbBase + plano.gb;
            const novoBonus = estado.bonus + plano.bonus;
            const novoTotalGbComBonus = novoGbBase + novoBonus;

            const existente = proximosEstados.get(novoValorCentavos);

            if (
              !existente ||
              novoTotalGbComBonus > existente.totalGbComBonus ||
              (novoTotalGbComBonus === existente.totalGbComBonus &&
                novoGbBase > existente.gbBase)
            ) {
              proximosEstados.set(novoValorCentavos, {
                gbBase: novoGbBase,
                bonus: novoBonus,
                totalGbComBonus: novoTotalGbComBonus,
                indicesPlanos: [...estado.indicesPlanos, plano.originalIndex],
              });
            }
          }
        }

        estadosAtuais = proximosEstados;
        if (estadosAtuais.size === 0) return null;
      }

      let melhorValorCentavos = -1;
      let melhorEstado: EstadoDP | null = null;

      for (const [valorFinalCentavos, estado] of estadosAtuais.entries()) {
        if (valorFinalCentavos < valorBaseCentavos) {
          continue;
        }

        if (ofertaEconomica) {
          if (
            valorFinalCentavos <= valorEcoCentavos ||
            estado.totalGbComBonus <= gbTotalEco
          ) {
            continue;
          }
        }

        if (
          !melhorEstado ||
          estado.totalGbComBonus > melhorEstado.totalGbComBonus ||
          (estado.totalGbComBonus === melhorEstado.totalGbComBonus &&
            valorFinalCentavos < melhorValorCentavos)
        ) {
          melhorEstado = estado;
          melhorValorCentavos = valorFinalCentavos;
        }
      }

      if (!melhorEstado) return null;

      const planos_por_linha = melhorEstado.indicesPlanos.map((idx) => ({
        gb: planos[idx].gb,
        valor: planos[idx].valor,
        bonus: planos[idx].bonus,
      }));

      return {
        combo: construirCombo(melhorEstado.indicesPlanos),
        planos_por_linha,
        total_gb: melhorEstado.gbBase,
        total_gb_com_bonus: melhorEstado.totalGbComBonus,
        total_valor: melhorValorCentavos / 100,
      };
    };

    let ofertaEncontrada = null;
    let margemAtual = this.MARGEM_AUMENTO_INICIAL;

    while (!ofertaEncontrada && margemAtual <= this.MARGEM_AUMENTO_MAXIMA) {
      ofertaEncontrada = buscarComLimite(margemAtual);
      if (!ofertaEncontrada) {
        margemAtual = this.arredondarCentavos(
          margemAtual + this.PASSO_MARGEM_AUMENTO,
        );
      }
    }

    return ofertaEncontrada;
  }
}
