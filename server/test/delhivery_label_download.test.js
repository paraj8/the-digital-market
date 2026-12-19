const test = require("node:test");
const assert = require("node:assert/strict");
const {
  downloadDelhiveryLabelDocument,
} = require("../src/modules/shipping/providers/delhivery/delhivery_label_download");

const pdfResponse = () => ({
  status: 200,
  headers: { "content-type": "application/pdf; charset=binary" },
  data: Buffer.from("%PDF-1.7\nmock document"),
});

test("Delhivery label proxy downloads only validated PDF documents from S3 hosts", async () => {
  let requestOptions;
  const document = await downloadDelhiveryLabelDocument(
    "https://bucket.s3.ap-south-1.amazonaws.com/label.pdf?signature=temporary",
    {
      httpClient: async (options) => {
        requestOptions = options;
        return pdfResponse();
      },
    }
  );
  assert.equal(document.contentType, "application/pdf");
  assert.equal(document.data.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.equal(requestOptions.maxRedirects, 0);
  assert.equal(requestOptions.headers.Authorization, undefined);
});

test("Delhivery label proxy rejects arbitrary hosts, redirects, and non-PDF content", async () => {
  let requests = 0;
  const httpClient = async () => {
    requests += 1;
    return {
      status: 200,
      headers: { "content-type": "text/html" },
      data: Buffer.from("<html>not a PDF</html>"),
    };
  };
  await assert.rejects(
    downloadDelhiveryLabelDocument("https://example.test/label.pdf", {
      httpClient,
    }),
    { code: "SHIPPING_LABEL_HOST_UNSUPPORTED" }
  );
  await assert.rejects(
    downloadDelhiveryLabelDocument(
      "https://bucket.s3.amazonaws.com/label.pdf",
      {
        httpClient: async () => ({
          status: 302,
          headers: { location: "https://example.test/redirect.pdf" },
        }),
      }
    ),
    { code: "SHIPPING_LABEL_HOST_UNSUPPORTED" }
  );
  await assert.rejects(
    downloadDelhiveryLabelDocument(
      "https://bucket.s3.amazonaws.com/label.pdf",
      { httpClient }
    ),
    { code: "SHIPPING_LABEL_RESPONSE_INVALID" }
  );
  assert.equal(requests, 1);
});
