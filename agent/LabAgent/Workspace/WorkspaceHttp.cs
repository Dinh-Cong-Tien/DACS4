using System.Net;
using System.Net.Http.Headers;

namespace LabAgent.Workspace;

/// <summary>
/// HTTP failure of a workspace download / upload. <see cref="StatusCode"/> null = network / timeout. Client errors
/// (403 wrong token, 409 closed, 413 too large…) are final; network errors, 408, 429 and 5xx are retried.
/// </summary>
public sealed class WorkspaceHttpException(string message, HttpStatusCode? statusCode = null, Exception? inner = null)
    : Exception(message, inner)
{
    public HttpStatusCode? StatusCode { get; } = statusCode;

    public bool Retryable => StatusCode is null or HttpStatusCode.RequestTimeout or HttpStatusCode.TooManyRequests
                             || (int)StatusCode >= 500;
}

/// <summary>Transport used by <see cref="WorkspaceManager"/> (fake in tests – never a real network call there).</summary>
public interface IWorkspaceHttp
{
    /// <summary>GET <paramref name="url"/> streamed into <paramref name="destination"/>; more than <paramref name="maxBytes"/> → abort.</summary>
    Task DownloadAsync(Uri url, Stream destination, long maxBytes, CancellationToken ct);

    /// <summary>POST <paramref name="zip"/> as <c>application/zip</c> with the given headers.</summary>
    Task UploadAsync(Uri url, Stream zip, IReadOnlyList<KeyValuePair<string, string>> headers, CancellationToken ct);
}

/// <summary>
/// <see cref="HttpClient"/> transport (docs/04 §15): 60 s timeout per request, download read as a stream and aborted
/// past the size limit, upload streamed from the zip file. Throws <see cref="WorkspaceHttpException"/>.
/// </summary>
public sealed class HttpWorkspaceClient : IWorkspaceHttp, IDisposable
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(60);
    private readonly HttpClient _http;

    /// <param name="handler">Test seam (stub handler); default = a plain <see cref="SocketsHttpHandler"/> without proxy.</param>
    public HttpWorkspaceClient(HttpMessageHandler? handler = null)
    {
        _http = new HttpClient(handler ?? new SocketsHttpHandler { UseProxy = false, PooledConnectionLifetime = TimeSpan.FromMinutes(2) })
        {
            Timeout = Timeout,
        };
    }

    public async Task DownloadAsync(Uri url, Stream destination, long maxBytes, CancellationToken ct)
    {
        try
        {
            using HttpResponseMessage resp = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                throw new WorkspaceHttpException($"HTTP {(int)resp.StatusCode}", resp.StatusCode);
            }

            if (resp.Content.Headers.ContentLength > maxBytes)
            {
                throw new WorkspaceHttpException($"File đề vượt {maxBytes / (1024 * 1024)} MB", HttpStatusCode.RequestEntityTooLarge);
            }

            await using Stream body = await resp.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
            byte[] buffer = new byte[81920];
            long total = 0;
            int read;
            while ((read = await body.ReadAsync(buffer, ct).ConfigureAwait(false)) > 0)
            {
                total += read;
                if (total > maxBytes)
                {
                    throw new WorkspaceHttpException($"File đề vượt {maxBytes / (1024 * 1024)} MB", HttpStatusCode.RequestEntityTooLarge);
                }

                await destination.WriteAsync(buffer.AsMemory(0, read), ct).ConfigureAwait(false);
            }
        }
        catch (HttpRequestException ex)
        {
            throw new WorkspaceHttpException($"Lỗi mạng: {ex.Message}", null, ex);
        }
        catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new WorkspaceHttpException("Hết thời gian chờ máy chủ", null, ex);
        }
    }

    public async Task UploadAsync(Uri url, Stream zip, IReadOnlyList<KeyValuePair<string, string>> headers, CancellationToken ct)
    {
        try
        {
            using var content = new StreamContent(zip);
            content.Headers.ContentType = new MediaTypeHeaderValue("application/zip");
            using var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = content };
            foreach ((string name, string value) in headers)
            {
                request.Headers.TryAddWithoutValidation(name, value);
            }

            using HttpResponseMessage resp = await _http.SendAsync(request, ct).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                throw new WorkspaceHttpException($"HTTP {(int)resp.StatusCode}", resp.StatusCode);
            }
        }
        catch (HttpRequestException ex)
        {
            throw new WorkspaceHttpException($"Lỗi mạng: {ex.Message}", null, ex);
        }
        catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new WorkspaceHttpException("Hết thời gian chờ máy chủ", null, ex);
        }
    }

    public void Dispose() => _http.Dispose();
}
