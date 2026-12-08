import axios from "axios";
import { calcularMesesAteInicioContrato } from "@/utils/calcular_tempo_contrato_por_meses.util";
import { obterDataInicioContrato } from "@/utils/calcular_dt_inicio_contrato.util";
import {
  formatarCNPJ,
  formatarCPF,
  formatarDataBR,
  limparPontuacao,
} from "@/utils/formataDados.util";
import { extrairEFormatarTelefonesDecisor } from "@/utils/formatarTelefonesDecisor.util";
import { extrairTelefonesEmpresaDaObservacao } from "@/utils/formatarTelefonesLinhasEmpresa.util";
import formatarObservacaoPlanosLinhas from "@/utils/formatarObservacao.util";
import {
  extrairEAnexarDecisorOmni,
  extrairEAnexarPdfDecisorOmni,
  gerarEAnexarImagemOmni,
  TOKEN_AXION,
  URL_OMNI_API,
} from "./omniGeradorLayoutService";

interface RotaFunilConfig {
  pipelineId: string;
  stageId: string;
  descricao: string;
}

const FUNIL_PADRAO: RotaFunilConfig = {
  pipelineId: "manual_a0c1018c-10e2-4088-b4db-074acbcc1eed",
  stageId: "manual_12342f70-1730-43eb-8ee8-ea9cf8674637",
  descricao: "Funil Padrão",
};

const ROTAS_FUNIL_POR_CONSULTOR: Record<string, RotaFunilConfig> = {
  "leticia.ohara@omniassessoria.com.br": {
    pipelineId: "tn8gypqoymt0zyhz77b6jfaw",
    stageId: "ku4y3zyb0k9qcspe8ckpxm7q",
    descricao: "Funil Exclusivo Letícia",
  },
  "aline.araujo@omniassessoria.com.br": {
    pipelineId: "o0ckyauq2sfgkf629schxxmp",
    stageId: "sbj51bvf1y2mofenuekqvnwt",
    descricao: "Funil Exclusivo Aline/Carolina",
  },
  "carolina.souza@omniassessoria.com.br": {
    pipelineId: "o0ckyauq2sfgkf629schxxmp",
    stageId: "sbj51bvf1y2mofenuekqvnwt",
    descricao: "Funil Exclusivo Aline/Carolina",
  },
};

export const API_OMNI_SINGLE = async ({
  servicos,
  tipoOperacao,
}: {
  servicos: any[];
  tipoOperacao?: string;
}) => {
  let sucessos = 0;
  let falhas = 0;
  let pulados = 0;
  let duplicados = 0;

  // Inclui automaticamente o funil padrão + todos os funis exclusivos sem repetição
  const pipelinesDuplicidade = Array.from(
    new Set([
      FUNIL_PADRAO.pipelineId,
      ...Object.values(ROTAS_FUNIL_POR_CONSULTOR).map(
        (rota) => rota.pipelineId,
      ),
    ]),
  );

  for (const servico of servicos) {
    console.log(
      `\n================================================================`,
    );
    console.log(`[Omni API Single] Iniciando processamento: ${servico.razao}`);

    try {
      const isExclusivo = tipoOperacao === "Exclusivo";
      const cnpjLimpo = limparPontuacao(servico.cnpj);
      const cnpjFormatado = formatarCNPJ(servico.cnpj);

      const resultDecisor = extrairEFormatarTelefonesDecisor(
        servico.decisor_numero,
        servico.decisor_num_obs,
      );
      const resultEmpresa = extrairTelefonesEmpresaDaObservacao(
        servico.observacao,
      );

      const dddFinal =
        resultEmpresa.dddPrincipal !== "00"
          ? resultEmpresa.dddPrincipal
          : resultDecisor.dddPrincipal !== "00"
            ? resultDecisor.dddPrincipal
            : "00";

      const indicacaoNormalizada = (servico.indicacao || "")
        .trim()
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");

      if (!isExclusivo) {
        const dddNumerico = parseInt(dddFinal, 10);
        if (isNaN(dddNumerico) || dddNumerico < 11 || dddNumerico > 19) {
          console.warn(
            `[Omni] 🚧 PULADO (Fora de SP ou Inválido): ${servico.razao} possui DDD ${dddFinal}.`,
          );
          pulados++;
          continue;
        }
        if (indicacaoNormalizada === "RENOVACAO" && dddFinal === "11") {
          console.warn(
            `[Omni] 🚧 PULADO: ${servico.razao} possui DDD 11 e é de RENOVACAO.`,
          );
          pulados++;
          continue;
        }
      } else {
        console.log(`[Omni] 🎯 Fluxo Exclusivo Ativo para ${servico.razao}`);
      }

      const dataFimFormatada = formatarDataBR(servico.dt_fim_contrato);
      const dataInicioFormatada = obterDataInicioContrato(
        servico.dt_fim_contrato,
      );
      const mesesContrato = calcularMesesAteInicioContrato(dataInicioFormatada);
      const isCarteira =
        servico.carteira && String(servico.carteira).trim() !== "";
      const emailConsultor = servico.consultor_email
        ? String(servico.consultor_email).trim().toLowerCase()
        : "";

      const decisorNome =
        servico.decisor_nome && servico.decisor_nome.trim() !== ""
          ? servico.decisor_nome.trim().toUpperCase()
          : null;
      const decisorCpf = servico.decisor_cpf
        ? formatarCPF(servico.decisor_cpf.trim())
        : "";
      const decisorEmail =
        servico.decisor_email && servico.decisor_email.trim() !== ""
          ? servico.decisor_email.trim()
          : null;

      const decisorPhonesArray: any[] = [];
      const numeroDecisorBruto =
        resultDecisor.telefonesFormatados || servico.decisor_numero;

      if (numeroDecisorBruto) {
        const numeroLimpoDecisor = String(numeroDecisorBruto).replace(
          /\D/g,
          "",
        );
        if (numeroLimpoDecisor) {
          decisorPhonesArray.push({
            number: numeroLimpoDecisor,
            label: "celular decisor",
            isMain: true,
          });
        }
      }

      const temDecisor = Boolean(
        decisorNome || decisorPhonesArray.length > 0 || decisorEmail,
      );
      const linhasPhonesArray: any[] = [];
      const linhasServico = Array.isArray(servico.linhas) ? servico.linhas : [];

      if (linhasServico.length > 0) {
        linhasServico.forEach((linha: any, index: number) => {
          const numeroBrutoLinha = String(
            linha.numero_linha || linha.numero || "",
          );
          const numeroLimpoLinha = numeroBrutoLinha.replace(/\D/g, "");

          if (numeroLimpoLinha) {
            linhasPhonesArray.push({
              number: numeroLimpoLinha,
              label: linha.plano || "Linha Móvel Claro",
              isMain: index === 0,
            });
          }
        });
      }

      if (linhasPhonesArray.length === 0 && servico.observacao) {
        const matchLinhas = servico.observacao.match(
          /Linhas:\s*(.*?)(?:\|\|\|\||$)/i,
        );
        if (matchLinhas && matchLinhas[1]) {
          const pedacos = matchLinhas[1].split("::");
          pedacos.forEach((pedaco: any, idx: any) => {
            const numLimpo = pedaco.replace(/\D/g, "");
            if (numLimpo.length >= 10 && numLimpo.length <= 11) {
              linhasPhonesArray.push({
                number: numLimpo,
                label: "Linha Móvel Claro",
                isMain: idx === 0,
              });
            }
          });
        }
      }

      if (
        linhasPhonesArray.length === 0 &&
        resultEmpresa?.telefonesFormatados
      ) {
        if (Array.isArray(resultEmpresa.telefonesFormatados)) {
          resultEmpresa.telefonesFormatados.forEach(
            (item: any, idx: number) => {
              const num =
                typeof item === "object"
                  ? String(item.number).replace(/\D/g, "")
                  : String(item).replace(/\D/g, "");
              if (num) {
                linhasPhonesArray.push({
                  number: num,
                  label:
                    typeof item === "object" && item.label
                      ? item.label
                      : "Linha Móvel Claro",
                  isMain: idx === 0,
                });
              }
            },
          );
        } else {
          const num = String(resultEmpresa.telefonesFormatados).replace(
            /\D/g,
            "",
          );
          if (num) {
            linhasPhonesArray.push({
              number: num,
              label: "Linha Móvel Claro",
              isMain: true,
            });
          }
        }
      }

      let infoDecisorStr = "";
      if (temDecisor) {
        const telefonesFormatadosString =
          decisorPhonesArray.length > 0
            ? decisorPhonesArray.map((p) => p.number).join(", ")
            : "NÃO INFORMADO";

        infoDecisorStr = `NOME: ${decisorNome || "NÃO INFORMADO"} ||||| > CPF: ${decisorCpf || "NÃO INFORMADO"} < ||||| > TELEFONES: ${telefonesFormatadosString} ||||| EMAILS: ${decisorEmail || "NÃO INFORMADO"} |||| Número Válido Whatsapp: ${servico.decisor_numero_valido_meta || "NÃO INFORMADO"}`;
      }

      const titleCard = isExclusivo
        ? `(${dddFinal}) DDD 11 >> ${servico.razao}`
        : `(${dddFinal}) ${servico.indicacao} >> ${servico.razao}${isCarteira ? ` >> CARTEIRA` : ""}`;

      const rawCustomFieldsObj = {
        "Título do Negócio": titleCard,
        Origem: "Claro Sistemas (CPC + EDOC)",
        "Carteira Territorio": servico.carteira_territorio,
        "Inicio do Contrato": dataInicioFormatada ?? null,
        "Final do Contrato": dataFimFormatada ?? null,
        "Tempo de Contrato": String(mesesContrato) ?? null,
        DDD: dddFinal ?? null,
        Endereço: String(servico.endereco) ?? null,
        FIXA: String(servico.fixa) ?? null,
        Observacao: formatarObservacaoPlanosLinhas(servico.observacao) ?? null,
        Indicacao: isExclusivo
          ? `DDD 11: ${servico.indicacao}`
          : servico.indicacao,
        Carteira: servico.carteira ?? null,
        "Informações DECISOR (Possível decisor)": infoDecisorStr ?? null,
        "Google Fontes Nome Fantasia":
          servico.decisor_google_fontes_nomes_fantasia ?? null,
        "Google Fontes Telefones":
          servico.decisor_google_fontes_telefones ?? null,
        "Google Fontes Emails": servico.decisor_google_fontes_emails ?? null,
        "Google Fontes Sites da Empresa":
          servico.decisor_google_fontes_sites ?? null,
        "Emails (Site da Empresa)": servico.site_empresarial_emails ?? null,
        "Telefones (Site da Empresa)":
          servico.site_empresarial_telefones ?? null,
      };

      const contactsPayload: any[] = [];

      if (linhasPhonesArray.length > 0) {
        contactsPayload.push({
          name: "Linhas da Empresa",
          roleHint: "Linhas móveis Claro",
          isPrimary: true,
          isDecisionMaker: false,
          phones: linhasPhonesArray,
        });
      }

      if (servico.site_empresarial_telefones) {
        const telefonesDoSite = servico.site_empresarial_telefones.split("||");
        const formatadosSitePhones: any[] = [];

        telefonesDoSite.forEach((tel: string, index: number) => {
          const numLimpo = String(tel).replace(/\D/g, "");
          if (numLimpo) {
            formatadosSitePhones.push({
              number: numLimpo,
              label: "Telefone do Site",
              isMain: index === 0,
            });
          }
        });

        if (formatadosSitePhones.length > 0) {
          contactsPayload.push({
            name: "Site Empresarial",
            roleHint: "Contatos retirados do site oficial da empresa",
            isPrimary: contactsPayload.length === 0,
            isDecisionMaker: false,
            phones: formatadosSitePhones,
          });
        }
      }

      const rotaExclusiva = ROTAS_FUNIL_POR_CONSULTOR[emailConsultor];
      const pipelineDefinido = rotaExclusiva
        ? rotaExclusiva.pipelineId
        : FUNIL_PADRAO.pipelineId;
      const stageDefinido = rotaExclusiva
        ? rotaExclusiva.stageId
        : FUNIL_PADRAO.stageId;

      if (rotaExclusiva) {
        console.log(
          `[Omni] 🔄 Roteamento Exclusivo Aplicado (${rotaExclusiva.descricao}): Pipeline [${pipelineDefinido}] | Stage [${stageDefinido}] para [${emailConsultor}].`,
        );
      }

      let leadJaTrabalhadoPeloConsultor = false;

      if (emailConsultor) {
        console.log(
          `[Passo Pré-Voo] 🔎 Verificando se o CNPJ ${cnpjLimpo} já foi trabalhado pelo consultor: ${emailConsultor}...`,
        );

        const variacoesDeCnpj = [cnpjLimpo, cnpjFormatado, servico.cnpj];

        for (const pipelineAlvo of pipelinesDuplicidade) {
          if (leadJaTrabalhadoPeloConsultor) break;

          for (
            let iteracao = 0;
            iteracao < variacoesDeCnpj.length;
            iteracao++
          ) {
            const termoBusca = variacoesDeCnpj[iteracao];
            if (!termoBusca) continue;

            try {
              const checkResponse = await axios.get(`${URL_OMNI_API}/deals`, {
                params: {
                  pipelineId: pipelineAlvo,
                  status: "all",
                  ownerId: emailConsultor,
                  q: termoBusca,
                  limit: 200,
                },
                headers: {
                  Authorization: `Bearer ${TOKEN_AXION}`,
                  "Content-Type": "application/json",
                },
              });

              const dealsEncontrados = checkResponse.data?.data || [];
              const leadPertenceAoConsultor = dealsEncontrados.some(
                (deal: any) => {
                  const docCrm = String(deal.companyCnpj || "").replace(
                    /\D/g,
                    "",
                  );
                  return docCrm === cnpjLimpo;
                },
              );

              if (leadPertenceAoConsultor) {
                console.warn(
                  `[Omni] 🛡️ BLOQUEADO: O lead ${cnpjFormatado} já existe no funil [${pipelineAlvo}] trabalhado por [${emailConsultor}]. Localizado na tentativa de formato ${iteracao + 1}.`,
                );
                leadJaTrabalhadoPeloConsultor = true;
                break;
              }
            } catch (checkError: any) {
              console.error(
                `[Omni] ⚠️ Falha na checagem de duplicidade (Tentativa Formato ${iteracao + 1}: ${termoBusca}). Erro:`,
                checkError.message,
              );
            }
          }
        }
      } else {
        console.warn(
          `[Omni] ⚠️ Consultor não possui E-mail mapeado. Checagem de dono será ignorada e o lead subirá abertamente.`,
        );
      }

      if (leadJaTrabalhadoPeloConsultor) {
        duplicados++;
        continue;
      }

      const payloadSingleCreation = {
        companyName: servico.razao,
        companyCnpj: cnpjFormatado,
        value: 0,
        pipelineId: pipelineDefinido,
        stageId: stageDefinido,
        user: emailConsultor !== "" ? emailConsultor : undefined,
        customFields: JSON.stringify(rawCustomFieldsObj),
        contacts: contactsPayload,
      };

      console.log(
        `[Passo 1] 🚀 Criando Negócio na API Omni (Pipeline: ${pipelineDefinido}, Etapa: ${stageDefinido})...`,
      );

      const responseCreation = await axios.post(
        `${URL_OMNI_API}/deals`,
        payloadSingleCreation,
        {
          headers: {
            Authorization: `Bearer ${TOKEN_AXION}`,
            "Content-Type": "application/json",
          },
        },
      );

      const dealIdCriado = responseCreation.data?.data?.id;

      if (dealIdCriado) {
        console.log(
          `[Passo 2] ✅ Negócio criado (ID: ${dealIdCriado}). Iniciando anexos de arquivos Omni...`,
        );

        await gerarEAnexarImagemOmni(
          dealIdCriado,
          servico,
          cnpjFormatado,
          "linhas",
        );

        if (indicacaoNormalizada === "RENOVACAO") {
          await gerarEAnexarImagemOmni(
            dealIdCriado,
            servico,
            cnpjFormatado,
            "proposta",
          );
        }

        const isCenarioPortabilidade =
          indicacaoNormalizada === "PORTABILIDADE" ||
          indicacaoNormalizada === "PRAZO EXCEDIDO" ||
          indicacaoNormalizada === "PRAZO LIMITADO";

        if (isCenarioPortabilidade) {
          await gerarEAnexarImagemOmni(
            dealIdCriado,
            servico,
            cnpjFormatado,
            "portabilidade",
          );
        }

        if (servico.servico_docdrive) {
          console.log(
            `[Orquestrador] Processando arquivos locais do Decisor para o Deal ${dealIdCriado}...`,
          );

          await Promise.allSettled([
            extrairEAnexarDecisorOmni(
              dealIdCriado,
              servico.servico_docdrive,
              cnpjLimpo,
              servico.seq_empresa,
            ),
            extrairEAnexarPdfDecisorOmni(
              dealIdCriado,
              servico.servico_docdrive,
              cnpjLimpo,
            ),
          ]);
        }

        sucessos++;
      } else {
        throw new Error(
          "API Omni retornou sucesso, mas não devolveu o ID estrutural do Deal.",
        );
      }
    } catch (err: any) {
      falhas++;
      console.error(
        `\n[!!! ERRO NO FLUXO !!!] Falha ao processar a empresa: ${servico.razao}`,
      );
      if (axios.isAxiosError(err)) {
        console.error(
          `Status HTTP: ${err.response?.status} | Rota: ${err.config?.url}`,
        );
        console.error(
          `Detalhes da Rejeição:`,
          JSON.stringify(err.response?.data, null, 2),
        );
      } else {
        console.error(`Erro Interno:`, err.message);
      }
    }
  }

  console.log(
    `\n================================================================`,
  );
  console.log(
    `🏁 [Orquestração Single API Finalizada] ✅ Sucessos: ${sucessos} | ❌ Falhas: ${falhas} | 🚧 Pulados: ${pulados} | 🛡️ Duplicados: ${duplicados}`,
  );

  return { sucessos, falhas, pulados, duplicados } as any;
};