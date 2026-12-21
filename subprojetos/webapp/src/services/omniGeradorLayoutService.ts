import axios from "axios";
import { URL_API_LOCAL } from "./api";

export const URL_OMNI_API = "https://omniassessoria.online/api/local/v1";
export const TOKEN_AXION = "axn_-jjcxVoIlR7NgWNPsszE_0mc9LIVGTBwxgKTNqL_iSM";

/**
 * Motor genérico de upload para a API Omni Local (Intenção -> Transferência -> Confirmação)
 */
export const uploadFileToOmni = async (
  dealId: string,
  blobArquivo: Blob,
  fileName: string,
  contentType: string = "image/png"
): Promise<boolean> => {
  try {
    const sizeBytes = blobArquivo.size;
    const initResponse = await axios.post(
      `${URL_OMNI_API}/deals/${dealId}/files`,
      { fileName, contentType, sizeBytes },
      {
        headers: {
          Authorization: `Bearer ${TOKEN_AXION}`,
          "Content-Type": "application/json",
        },
      }
    );

    const { data: fileData, upload } = initResponse.data;

    await axios({
      method: upload.method,
      url: upload.url,
      headers: upload.headers,
      data: blobArquivo,
    });

    const completeResponse = await axios.post(
      `${URL_OMNI_API}/files/${fileData.id}/complete`,
      {},
      {
        headers: {
          Authorization: `Bearer ${TOKEN_AXION}`,
        },
      }
    );

    return completeResponse.data?.ok === true;
  } catch (error: any) {
    console.error(
      `❌ [Storage Omni] Falha no ciclo de upload para Deal [${dealId}] - Arquivo: ${fileName}`
    );
    if (error.response) console.error("Detalhes:", error.response.data);
    return false;
  }
};

/**
 * Extrai a imagem do Decisor no Servidor Local e anexa no Deal do Omni CRM
 */
export const extrairEAnexarDecisorOmni = async (
  dealId: string,
  caminhoBancoUrl: string,
  cnpjLimpo: string,
  seqEmpresa: string | number
) => {
  try {
    if (!caminhoBancoUrl) return;

    console.log(
      `[Storage] 🔎 Buscando imagem do Decisor no Servidor Local para CNPJ: ${cnpjLimpo}...`
    );
    const response = await axios.post(
      `${URL_API_LOCAL}/api/armazenamento-local/buscar-decisor`,
      { url_pasta: caminhoBancoUrl, cnpj: cnpjLimpo }
    );

    const base64 = response.data?.imagemBase64;
    if (!base64) {
      console.log(
        `[Storage] ⚠️ Nenhuma imagem de decisor encontrada para o CNPJ ${cnpjLimpo}.`
      );
      return;
    }

    const base64DataStr = base64.includes("data:image")
      ? base64
      : `data:image/png;base64,${base64}`;
    const responseFetch = await fetch(base64DataStr);
    const blobImagem = await responseFetch.blob();

    console.log(
      `[Anexo] 📎 Fazendo upload da Imagem do Decisor para o Deal ${dealId} no Omni...`
    );
    const sucesso = await uploadFileToOmni(
      dealId,
      blobImagem,
      `DECISOR_${seqEmpresa}.png`,
      "image/png"
    );

    if (sucesso) {
      console.log(`[Anexo Omni] ✅ Imagem do Decisor anexada com sucesso!`);
    }
  } catch (err: any) {
    if (axios.isAxiosError(err) && err.response?.status === 404) {
      console.log(
        `[Storage] ⚠️ Nenhuma imagem de decisor localizada na pasta do CNPJ ${cnpjLimpo}.`
      );
      return;
    }
    console.error(
      `[Anexo Omni] ❌ Erro na cadeia de Imagem do Decisor (Deal ${dealId}):`,
      err.message
    );
  }
};

/**
 * Extrai o PDF do Decisor no Servidor Local e anexa no Deal do Omni CRM
 */
export const extrairEAnexarPdfDecisorOmni = async (
  dealId: string,
  caminhoBancoUrl: string,
  cnpjLimpo: string
) => {
  try {
    if (!caminhoBancoUrl) return;

    console.log(
      `[Storage] 🔎 Buscando PDF do Decisor no Servidor Local para CNPJ: ${cnpjLimpo}...`
    );
    const response = await axios.post(
      `${URL_API_LOCAL}/api/armazenamento-local/buscar-decisor-pdf`,
      { url_pasta: caminhoBancoUrl, cnpj: cnpjLimpo }
    );

    const base64 = response.data?.pdfBase64;
    if (!base64) {
      console.log(
        `[Storage] ⚠️ Nenhum PDF de decisor encontrado para o CNPJ ${cnpjLimpo}.`
      );
      return;
    }

    const base64DataStr = base64.includes("data:application/pdf")
      ? base64
      : `data:application/pdf;base64,${base64}`;

    const responseFetch = await fetch(base64DataStr);
    const blobPdf = await responseFetch.blob();

    console.log(
      `[Anexo] 📎 Fazendo upload do PDF do Decisor para o Deal ${dealId} no Omni...`
    );
    const sucesso = await uploadFileToOmni(
      dealId,
      blobPdf,
      `${cnpjLimpo}.pdf`,
      "application/pdf"
    );

    if (sucesso) {
      console.log(`[Anexo Omni] ✅ PDF do Decisor anexado com sucesso!`);
    }
  } catch (err: any) {
    if (axios.isAxiosError(err) && err.response?.status === 404) {
      console.log(
        `[Storage] ⚠️ Nenhum PDF de decisor localizado na pasta do CNPJ ${cnpjLimpo}.`
      );
      return;
    }
    console.error(
      `[Anexo Omni] ❌ Erro na cadeia do PDF do Decisor (Deal ${dealId}):`,
      err.message
    );
  }
};

/**
 * Extrai o PDF da Fatura ("fatura" / "FATURA") no Servidor Local e anexa no Deal do Omni CRM
 */
export const extrairEAnexarPdfFaturaOmni = async (
  dealId: string,
  caminhoBancoUrl: string,
  cnpjLimpo: string
) => {
  try {
    if (!cnpjLimpo) return;

    console.log(
      `[Storage] 🔎 Buscando PDF da Fatura no Servidor Local para CNPJ: ${cnpjLimpo}...`
    );
    const response = await axios.post(
      `${URL_API_LOCAL}/api/armazenamento-local/buscar-fatura-pdf`,
      { url_pasta: caminhoBancoUrl || "", cnpj: cnpjLimpo }
    );

    const base64 = response.data?.pdfBase64;
    if (!base64) {
      console.log(
        `[Storage] ⚠️ Nenhum PDF de fatura encontrado para o CNPJ ${cnpjLimpo}.`
      );
      return;
    }

    const base64DataStr = base64.includes("data:application/pdf")
      ? base64
      : `data:application/pdf;base64,${base64}`;

    const responseFetch = await fetch(base64DataStr);
    const blobPdf = await responseFetch.blob();

    console.log(
      `[Anexo] 📎 Fazendo upload do PDF da Fatura para o Deal ${dealId} no Omni...`
    );
    const sucesso = await uploadFileToOmni(
      dealId,
      blobPdf,
      `FATURA_${cnpjLimpo}.pdf`,
      "application/pdf"
    );

    if (sucesso) {
      console.log(`[Anexo Omni] ✅ PDF da Fatura anexado com sucesso!`);
    }
  } catch (err: any) {
    if (axios.isAxiosError(err) && err.response?.status === 404) {
      console.log(
        `[Storage] ⚠️ Nenhum PDF de fatura localizado na pasta do CNPJ ${cnpjLimpo}.`
      );
      return;
    }
    console.error(
      `[Anexo Omni] ❌ Erro na cadeia do PDF da Fatura (Deal ${dealId}):`,
      err.message
    );
  }
};