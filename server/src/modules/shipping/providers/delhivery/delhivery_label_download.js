const { ShippingError } = require("../../shipping_errors");

const MAX_LABEL_BYTES = 10 * 1024 * 1024;
const LABEL_TIMEOUT_MS = 15000;

const isAllowedS3Hostname = (hostname) =>
  hostname === "s3.amazonaws.com" ||
  /^s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/i.test(hostname) ||
  /^[a-z0-9.-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/i.test(hostname);

const parseS3LabelUrl = (value) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ShippingError(
      "The saved Delhivery label URL is invalid.",
      502,
      "SHIPPING_LABEL_URL_INVALID"
    );
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    !isAllowedS3Hostname(url.hostname.toLowerCase())
  ) {
    throw new ShippingError(
      "The saved label is not hosted on a supported secure Delhivery S3 endpoint.",
      502,
      "SHIPPING_LABEL_HOST_UNSUPPORTED"
    );
  }
  return url;
};

const responseHeader = (headers, name) => {
  if (typeof headers?.get === "function") return headers.get(name);
  const key = Object.keys(headers || {}).find(
    (headerName) => headerName.toLowerCase() === name.toLowerCase()
  );
  return key ? headers[key] : undefined;
};

const fetchPdf = async (url, httpClient, redirectCount = 0) => {
  let response;
  try {
    response = await httpClient({
      method: "GET",
      url: url.toString(),
      headers: { Accept: "application/pdf" },
      responseType: "arraybuffer",
      timeout: LABEL_TIMEOUT_MS,
      maxRedirects: 0,
      maxContentLength: MAX_LABEL_BYTES,
      maxBodyLength: MAX_LABEL_BYTES,
    });
  } catch {
    throw new ShippingError(
      "The saved Delhivery label could not be downloaded.",
      502,
      "SHIPPING_LABEL_DOWNLOAD_FAILED"
    );
  }

  if (
    Number.isInteger(response?.status) &&
    response.status >= 300 &&
    response.status < 400
  ) {
    const location = responseHeader(response.headers, "location");
    if (redirectCount >= 1 || typeof location !== "string") {
      throw new ShippingError(
        "The Delhivery label download returned an unsupported redirect.",
        502,
        "SHIPPING_LABEL_REDIRECT_UNSUPPORTED"
      );
    }
    let redirectedUrl;
    try {
      redirectedUrl = parseS3LabelUrl(new URL(location, url).toString());
    } catch (error) {
      if (error instanceof ShippingError) throw error;
      throw new ShippingError(
        "The Delhivery label download returned an invalid redirect.",
        502,
        "SHIPPING_LABEL_REDIRECT_UNSUPPORTED"
      );
    }
    return fetchPdf(redirectedUrl, httpClient, redirectCount + 1);
  }

  const contentType = String(
    responseHeader(response?.headers, "content-type") || ""
  )
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (response?.status !== 200 || contentType !== "application/pdf") {
    throw new ShippingError(
      "The Delhivery label response was not a PDF.",
      502,
      "SHIPPING_LABEL_RESPONSE_INVALID"
    );
  }

  let data;
  try {
    data = Buffer.isBuffer(response.data)
      ? response.data
      : Buffer.from(response.data || []);
  } catch {
    throw new ShippingError(
      "The Delhivery label response was not a valid PDF document.",
      502,
      "SHIPPING_LABEL_RESPONSE_INVALID"
    );
  }
  if (
    data.length === 0 ||
    data.length > MAX_LABEL_BYTES ||
    data.subarray(0, 5).toString("ascii") !== "%PDF-"
  ) {
    throw new ShippingError(
      "The Delhivery label response was not a valid PDF document.",
      502,
      "SHIPPING_LABEL_RESPONSE_INVALID"
    );
  }
  return { data, contentType };
};

const downloadDelhiveryLabelDocument = async (
  value,
  { httpClient } = {}
) => {
  if (typeof httpClient !== "function") {
    throw new ShippingError(
      "The Delhivery label downloader is not configured.",
      503,
      "SHIPPING_OPERATION_UNSUPPORTED"
    );
  }
  return fetchPdf(parseS3LabelUrl(value), httpClient);
};

module.exports = {
  downloadDelhiveryLabelDocument,
  isAllowedS3Hostname,
  parseS3LabelUrl,
};
