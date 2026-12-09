namespace MetroSign;

/// <summary>
/// Fetches a sign's live data for it. The script says which addresses and how often (see
/// SignLogic.LiveUrls); what comes back is handed to SignLogic.Feed. A failure of any kind is
/// not an error for the saver: the sign goes on with simulated trains.
/// </summary>
public static class LiveFetcher
{
    private static readonly HttpClient Http = Create();

    private static HttpClient Create()
    {
        var http = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("MetroSign-screen-saver");
        return http;
    }

    /// <summary>Every address's body, in order; null if any of them could not be fetched.</summary>
    public static async Task<byte[][]?> FetchAsync(IReadOnlyList<string> urls, CancellationToken cancel = default)
    {
        try
        {
            var bodies = new byte[urls.Count][];
            for (var i = 0; i < urls.Count; i++)
            {
                using var response = await Http.GetAsync(urls[i], cancel).ConfigureAwait(false);
                if (!response.IsSuccessStatusCode) return null;
                bodies[i] = await response.Content.ReadAsByteArrayAsync(cancel).ConfigureAwait(false);
            }
            return bodies;
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or IOException)
        {
            return null;
        }
    }
}
